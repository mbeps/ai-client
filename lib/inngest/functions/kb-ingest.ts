import { and, eq, inArray } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import {
  ingestDocumentExtractStage,
  ingestDocumentFinalizeStage,
  syncKnowledgebaseIndexStatus,
} from "@/lib/rag/ingest";

const log = getLogger(["app", "inngest", "kb", "ingest"]);

const INGEST_RETRIES = 2;

function unwrapStage<T>(
  result:
    | { ok: true; value: T }
    | {
        ok: false;
        error: { kind: "retryable" | "permanent"; message: string };
      },
): T {
  if (result.ok) return result.value;
  const kind = result.error.kind;
  switch (kind) {
    case "permanent":
      throw new NonRetriableError(result.error.message);
    case "retryable":
      throw new Error(result.error.message);
    default:
      kind satisfies never;
      throw new Error("Unhandled ingestion stage outcome");
  }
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
    retries: INGEST_RETRIES,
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
        const errorMessage = "Document ingestion failed. Please try again.";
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
    const markFailedOnRetriableError = (attempt ?? 0) >= INGEST_RETRIES;

    const stage = await step.run("extract-and-embed", async () => {
      log.info("Starting extract-and-embed for document {documentId}", {
        documentId,
        userId,
      });

      return unwrapStage(
        await ingestDocumentExtractStage(documentId, userId, {
          markFailedOnRetriableError,
        }),
      );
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

        const result = unwrapStage(
          await ingestDocumentFinalizeStage(documentId, userId, stage, {
            markFailedOnRetriableError,
            kbId,
          }),
        );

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

    // Retry reconciliation independently; never re-run successful indexing.
    await step.run("reconcile-knowledgebase-status", () =>
      syncKnowledgebaseIndexStatus(kbId),
    );

    return { success: true, documentId };
  },
);
