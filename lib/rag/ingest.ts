import { and, eq, inArray } from "drizzle-orm";
import { KB_CONFIG } from "@/config/knowledgebase";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { normalizeIngestErrorMessage } from "@/lib/error/normalize-ingest-error";
import { toAppError } from "@/lib/error/to-app-error";
import { getLogger } from "@/lib/logger";
import {
  runExtractAndEmbedStage,
  runMetadataAndFinalizeStage,
} from "@/lib/rag/ingest-pipeline";
import {
  buildFailedIngestSteps,
  createInitialIngestSteps,
} from "@/lib/rag/ingest-steps";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
import { ok } from "@/lib/result/ok";
import { deleteObject } from "@/lib/storage/delete-object";
import { downloadObject } from "@/lib/storage/download-object";
import type { KbIngestStepId } from "@/types/knowledgebase/kb-ingest-steps";
import type { IngestExtractStageResult } from "@/types/lib/rag/extract-document-metadata";

const log = getLogger(["app", "rag", "ingest"]);

/**
 * Synchronizes the parent knowledgebase index status based on in-flight documents.
 * Never touches "stale" (model-switch reindex required) and never downgrades "ready"
 * to "indexing" during single-document uploads; transitions "indexing" -> "ready"
 * only when no documents remain pending/processing.
 *
 * @param kbId - Knowledge base identifier
 */
export async function syncKnowledgebaseIndexStatus(
  kbId: string,
): Promise<void> {
  const remaining = await db
    .select({ id: kbDocument.id })
    .from(kbDocument)
    .where(
      and(
        eq(kbDocument.kbId, kbId),
        inArray(kbDocument.status, ["pending", "processing"]),
      ),
    )
    .limit(1);

  if (remaining.length > 0) {
    return;
  }

  await db
    .update(knowledgebase)
    .set({
      indexStatus: "ready",
      lastIndexedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(knowledgebase.id, kbId),
        eq(knowledgebase.indexStatus, "indexing"),
      ),
    );
}

/**
 * Error codes that should not be retried by the durable ingestion pipeline.
 */
const NON_RETRIABLE_INGEST_CODES = new Set<string>([
  ERROR_CODE.NOT_FOUND,
  ERROR_CODE.RAG_EXTRACTION_EMPTY,
  ERROR_CODE.PROVIDER_NOT_CONFIGURED,
  ERROR_CODE.PROVIDER_KEY_CORRUPTED,
  ERROR_CODE.INVALID_API_KEY,
  ERROR_CODE.FILE_TOO_LARGE,
]);

/** Persists safe failure details only for permanent or exhausted attempts. */
async function handleIngestFailure(params: {
  err: unknown;
  documentId: string;
  kbId: string;
  activeStep: KbIngestStepId;
  markFailedOnRetriableError: boolean;
}) {
  const { err, documentId, kbId, activeStep, markFailedOnRetriableError } =
    params;
  const isRateLimit = isRateLimitError(err);
  const errorMessage = normalizeIngestErrorMessage(err);
  const appErr = toAppError(err);
  const isNonRetriable =
    !isRateLimit && NON_RETRIABLE_INGEST_CODES.has(appErr.code);

  if (markFailedOnRetriableError || isNonRetriable) {
    await db
      .update(kbDocument)
      .set({
        status: "failed",
        statusMessage: errorMessage,
        ingestSteps: buildFailedIngestSteps(activeStep, errorMessage),
        updatedAt: new Date(),
      })
      .where(
        and(eq(kbDocument.id, documentId), eq(kbDocument.status, "processing")),
      );

    // Status reconciliation is secondary: it must not hide the primary failure.
    await syncKnowledgebaseIndexStatus(kbId).catch(() => {
      log.warn(
        "Failed to reconcile knowledge base status after ingestion failure",
      );
    });
  }

  return {
    ok: false as const,
    error: {
      kind: isNonRetriable ? ("permanent" as const) : ("retryable" as const),
      message: errorMessage,
    },
  };
}

/**
 * Step 1 entry point for durable `kb-ingest`: fetches file from S3, marks document
 * `processing`, and runs extraction/chunking/embedding/Qdrant upsert.
 */
export async function ingestDocumentExtractStage(
  documentId: string,
  userId: string,
  options?: { markFailedOnRetriableError?: boolean },
) {
  const [doc] = await db
    .select()
    .from(kbDocument)
    .where(and(eq(kbDocument.id, documentId), eq(kbDocument.userId, userId)));

  if (!doc) return ok<IngestExtractStageResult>({ deleted: true });

  let activeStep: KbIngestStepId = "extracting";
  await db
    .update(kbDocument)
    .set({
      status: "processing",
      statusMessage: null,
      ingestSteps: createInitialIngestSteps({
        uploading: { status: "completed" },
        extracting: { status: "loading" },
      }),
      updatedAt: new Date(),
    })
    .where(eq(kbDocument.id, documentId));

  try {
    const buffer = await downloadObject(doc.s3Key, {
      maxBytes: KB_CONFIG.MAX_FILE_SIZE_BYTES,
    });
    return ok(
      await runExtractAndEmbedStage(doc, buffer, userId, undefined, (step) => {
        activeStep = step;
      }),
    );
  } catch (err) {
    return handleIngestFailure({
      err,
      documentId,
      kbId: doc.kbId,
      activeStep,
      markFailedOnRetriableError: options?.markFailedOnRetriableError ?? true,
    });
  }
}

/**
 * Step 2 entry point for durable `kb-ingest`: runs metadata/TOC extraction,
 * document relation generation, marks the document `ready`, and syncs KB status.
 */
export async function ingestDocumentFinalizeStage(
  documentId: string,
  userId: string,
  stage: Extract<IngestExtractStageResult, { deleted: false }>,
  options?: {
    markFailedOnRetriableError?: boolean;
    kbId?: string;
    s3Key?: string;
  },
) {
  const [doc] = await db
    .select()
    .from(kbDocument)
    .where(and(eq(kbDocument.id, documentId), eq(kbDocument.userId, userId)));

  if (!doc) {
    await deletePointsByDocumentId(documentId).catch((err) => {
      log.warn(
        "Failed to delete Qdrant points after concurrent deletion (documentId: {documentId}): {error}",
        {
          documentId,
          error: err instanceof Error ? err.message : String(err),
        },
      );
    });
    const sidecarSourceKey = options?.s3Key ?? stage.s3Key;
    if (sidecarSourceKey) {
      const sidecarKey = getExtractedSidecarKey(sidecarSourceKey);
      await deleteObject(sidecarKey).catch((err) => {
        log.warn(
          "Failed to delete OCR sidecar after concurrent deletion (documentId: {documentId}, key: {key}): {error}",
          {
            documentId,
            key: sidecarKey,
            error: err instanceof Error ? err.message : String(err),
          },
        );
      });
    }
    if (options?.kbId) {
      await syncKnowledgebaseIndexStatus(options.kbId);
    }
    return ok({ deleted: true });
  }

  let activeStep: KbIngestStepId = "metadata";
  try {
    await runMetadataAndFinalizeStage(doc, stage, userId, (step) => {
      activeStep = step;
    });
  } catch (err) {
    return handleIngestFailure({
      err,
      documentId,
      kbId: doc.kbId,
      activeStep,
      markFailedOnRetriableError: options?.markFailedOnRetriableError ?? true,
    });
  }
  return ok({ deleted: false });
}
