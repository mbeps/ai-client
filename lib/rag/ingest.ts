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
import { ingestDocumentPipeline } from "@/lib/rag/ingest-pipeline";
import {
  buildFailedIngestSteps,
  createInitialIngestSteps,
} from "@/lib/rag/ingest-steps";
import { downloadObject } from "@/lib/storage/download-object";
import type { KbIngestStepId } from "@/types/knowledgebase/kb-ingest-steps";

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

const NON_RETRIABLE_INGEST_CODES = new Set<string>([
  ERROR_CODE.NOT_FOUND,
  ERROR_CODE.RAG_EXTRACTION_EMPTY,
  ERROR_CODE.PROVIDER_NOT_CONFIGURED,
  ERROR_CODE.INVALID_API_KEY,
  ERROR_CODE.FILE_TOO_LARGE,
]);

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
    const isRateLimit = isRateLimitError(err);
    const errorMessage = normalizeIngestErrorMessage(err);
    const appErr = toAppError(err);
    const isNonRetriable =
      err instanceof NonRetriableError ||
      NON_RETRIABLE_INGEST_CODES.has(appErr.code);

    if ((options?.markFailedOnRetriableError ?? true) || isNonRetriable) {
      await db
        .update(kbDocument)
        .set({
          status: "failed",
          statusMessage: errorMessage,
          ingestSteps: buildFailedIngestSteps(activeStep, errorMessage),
          updatedAt: new Date(),
        })
        .where(eq(kbDocument.id, documentId));

      await syncKnowledgebaseIndexStatus(doc.kbId);
    }

    if (isRateLimit) {
      throw new RateLimitError(errorMessage);
    }
    throw err;
  }
}
