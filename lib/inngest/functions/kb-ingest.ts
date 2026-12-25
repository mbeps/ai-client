import { and, eq, inArray } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import {
  ingestDocumentExtractStage,
  ingestDocumentFinalizeStage,
  syncKnowledgebaseIndexStatus,
} from "@/lib/rag/ingest";

const log = getLogger(["app", "inngest", "kb", "ingest"]);

function rethrowNonRetriable(err: unknown): never {
  const appErr = toAppError(err);
  if (
    appErr.code === ERROR_CODE.NOT_FOUND ||
    appErr.code === ERROR_CODE.RAG_EXTRACTION_EMPTY ||
    appErr.code === ERROR_CODE.PROVIDER_NOT_CONFIGURED ||
    appErr.code === ERROR_CODE.INVALID_API_KEY ||
    appErr.code === ERROR_CODE.FILE_TOO_LARGE
  ) {
    throw new NonRetriableError(appErr.message, { cause: err });
  }
  throw err;
}

/**
 * Inngest durable function ingesting a single knowledge base document in 2 bounded
 * checkpointed steps (`extract-and-embed` -> `metadata-relations-and-finalize`)
 * with per-user concurrency limiting.
 *
 * @author Maruf Bepary
 */
export const ingestKbDocumentFunction = inngest.createFunction(
  {
    id: "ingest-kb-document",
    singleton: { key: "event.data.documentId", mode: "skip" },
    concurrency: [{ key: "event.data.userId", limit: 3 }],
    retries: 2,
    cancelOn: [
      {
        event: "knowledgebase/document.cancel",
        if: "async.data.documentId == event.data.documentId",
      },
      {
        event: "knowledgebase/reindex.cancel",
        if: "async.data.kbId == event.data.kbId",
      },
    ],
    onFailure: async ({ event }) => {
      const { documentId, kbId } = event.data.event.data as {
        documentId?: string;
        kbId?: string;
      };
      if (documentId) {
        const errorMessage =
          event.data.error?.message || "Document ingestion failed.";
        await db
          .update(kbDocument)
          .set({
            status: "failed",
            statusMessage: errorMessage,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(kbDocument.id, documentId),
              inArray(kbDocument.status, ["pending", "processing"]),
            ),
          );
      }
      if (kbId) {
        await syncKnowledgebaseIndexStatus(kbId);
      }
    },
    triggers: [{ event: "knowledgebase/document.ingest" }],
  },
  async ({ event, step, attempt }) => {
    const { documentId, userId, kbId } = event.data;
    const markFailedOnRetriableError = (attempt ?? 0) >= 2;

    const stage = await step.run("extract-and-embed", async () => {
      log.info("Starting extract-and-embed for document {documentId}", {
        documentId,
        userId,
      });

      try {
        return await ingestDocumentExtractStage(documentId, userId, {
          markFailedOnRetriableError,
        });
      } catch (err) {
        rethrowNonRetriable(err);
      }
    });

    if (stage.deleted) {
      return { success: true, documentId, deleted: true };
    }

    const finalizeResult = await step.run(
      "metadata-relations-and-finalize",
      async () => {
        log.info(
          "Starting metadata-relations-and-finalize for document {documentId}",
          { documentId, userId },
        );

        let result: { deleted: boolean };
        try {
          result = await ingestDocumentFinalizeStage(
            documentId,
            userId,
            stage,
            {
              markFailedOnRetriableError,
              kbId,
            },
          );
        } catch (err) {
          rethrowNonRetriable(err);
        }

        log.info("Completed durable ingestion for document {documentId}", {
          documentId,
          userId,
        });
        return result;
      },
    );

    if (finalizeResult?.deleted) {
      return { success: true, documentId, deleted: true };
    }

    return { success: true, documentId };
  },
);
