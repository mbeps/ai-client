import { and, eq, inArray } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { KB_CONFIG } from "@/config/knowledgebase";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { normalizeIngestErrorMessage } from "@/lib/error/normalize-ingest-error";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { toAppError } from "@/lib/error/to-app-error";
import { getLogger } from "@/lib/logger";
import {
  ingestDocumentPipeline,
  runExtractAndEmbedStage,
  runMetadataAndFinalizeStage,
} from "@/lib/rag/ingest-pipeline";
import {
  buildFailedIngestSteps,
  createInitialIngestSteps,
} from "@/lib/rag/ingest-steps";
import { getExtractedSidecarKey } from "@/lib/rag/ocr-sidecar-key";
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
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

export const NON_RETRIABLE_INGEST_CODES = new Set<string>([
  ERROR_CODE.NOT_FOUND,
  ERROR_CODE.RAG_EXTRACTION_EMPTY,
  ERROR_CODE.PROVIDER_NOT_CONFIGURED,
  ERROR_CODE.INVALID_API_KEY,
  ERROR_CODE.FILE_TOO_LARGE,
]);

async function handleIngestFailure(params: {
  err: unknown;
  documentId: string;
  kbId: string;
  activeStep: KbIngestStepId;
  markFailedOnRetriableError: boolean;
}): Promise<never> {
  const { err, documentId, kbId, activeStep, markFailedOnRetriableError } =
    params;
  const isRateLimit = isRateLimitError(err);
  const errorMessage = normalizeIngestErrorMessage(err);
  const appErr = toAppError(err);
  const isNonRetriable =
    err instanceof NonRetriableError ||
    NON_RETRIABLE_INGEST_CODES.has(appErr.code);

  if (markFailedOnRetriableError || isNonRetriable) {
    await db
      .update(kbDocument)
      .set({
        status: "failed",
        statusMessage: errorMessage,
        ingestSteps: buildFailedIngestSteps(activeStep, errorMessage),
        updatedAt: new Date(),
      })
      .where(eq(kbDocument.id, documentId));

    await syncKnowledgebaseIndexStatus(kbId);
  }

  if (isRateLimit) {
    throw new RateLimitError(errorMessage);
  }
  throw err;
}

/**
 * Step 1 entry point for durable `kb-ingest`: fetches file from S3, marks document
 * `processing`, and runs extraction/chunking/embedding/Qdrant upsert.
 */
export async function ingestDocumentExtractStage(
  documentId: string,
  userId: string,
  options?: { markFailedOnRetriableError?: boolean },
): Promise<IngestExtractStageResult> {
  const [doc] = await db
    .select()
    .from(kbDocument)
    .where(and(eq(kbDocument.id, documentId), eq(kbDocument.userId, userId)));

  if (!doc) throw new NonRetriableError(`Document not found: ${documentId}`);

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
    return await runExtractAndEmbedStage(
      doc,
      buffer,
      userId,
      undefined,
      (step) => {
        activeStep = step;
      },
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
): Promise<{ deleted: boolean }> {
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
    return { deleted: true };
  }

  let activeStep: KbIngestStepId = "metadata";
  try {
    await runMetadataAndFinalizeStage(doc, stage, userId, (step) => {
      activeStep = step;
    });
    await syncKnowledgebaseIndexStatus(doc.kbId);
  } catch (err) {
    await handleIngestFailure({
      err,
      documentId,
      kbId: doc.kbId,
      activeStep,
      markFailedOnRetriableError: options?.markFailedOnRetriableError ?? true,
    });
  }
  return { deleted: false };
}

/**
 * Extracts, chunks, and embeds a KB document. Updates status from pending→processing→ready/failed.
 * Marks document failed on empty extraction or rate limits (or when `markFailedOnRetriableError` is true), then re-throws.
 *
 * @async
 * @param documentId - Document UUID to ingest
 * @param userId - User ID for per-user embedding provider
 * @param options - Optional ingestion behavior flags
 * @throws If document not found, extraction fails, or rate limit exceeded
 * @author Maruf Bepary
 */
export async function ingestDocument(
  documentId: string,
  userId: string,
  options?: { markFailedOnRetriableError?: boolean },
): Promise<void> {
  const [doc] = await db
    .select()
    .from(kbDocument)
    .where(and(eq(kbDocument.id, documentId), eq(kbDocument.userId, userId)));

  if (!doc) throw new NonRetriableError(`Document not found: ${documentId}`);

  // Mark as processing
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
    // Fetch file from S3 with size bound
    const buffer = await downloadObject(doc.s3Key, {
      maxBytes: KB_CONFIG.MAX_FILE_SIZE_BYTES,
    });

    await ingestDocumentPipeline(doc, buffer, userId, undefined, (step) => {
      activeStep = step;
    });

    await syncKnowledgebaseIndexStatus(doc.kbId);
  } catch (err) {
    await handleIngestFailure({
      err,
      documentId,
      kbId: doc.kbId,
      activeStep,
      markFailedOnRetriableError: options?.markFailedOnRetriableError ?? true,
    });
  }
}
