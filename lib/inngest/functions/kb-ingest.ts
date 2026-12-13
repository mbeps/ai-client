import { and, eq, inArray } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { ingestDocument, syncKnowledgebaseIndexStatus } from "@/lib/rag/ingest";

const log = getLogger(["app", "inngest", "kb", "ingest"]);

/**
 * Inngest durable function ingesting a single knowledge base document.
 * Checkpoints extraction, chunking, and embedding creation.
 *
 * @author Maruf Bepary
 */
export const ingestKbDocumentFunction = inngest.createFunction(
  {
    id: "ingest-kb-document",
    singleton: { key: "event.data.documentId", mode: "skip" },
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
    const { documentId, userId } = event.data;

    await step.run("ingest-document-pipeline", async () => {
      log.info("Starting durable ingestion for document {documentId}", {
        documentId,
        userId,
      });

      try {
        await ingestDocument(documentId, userId, {
          markFailedOnRetriableError: (attempt ?? 0) >= 2,
        });
      } catch (err) {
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

      log.info("Completed durable ingestion for document {documentId}", {
        documentId,
        userId,
      });
    });

    return { success: true, documentId };
  },
);
