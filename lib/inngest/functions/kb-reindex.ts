import { and, eq } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { createInitialIngestSteps } from "@/lib/rag/ingest-steps";

const log = getLogger(["app", "inngest", "kb", "reindex"]);

/**
 * Inngest durable function re-indexing an entire knowledge base.
 * Dispatches parallel ingestion jobs for all documents and manages indexStatus.
 *
 * @author Maruf Bepary
 */
export const reindexKbFunction = inngest.createFunction(
  {
    id: "reindex-knowledgebase",
    singleton: { key: "event.data.kbId", mode: "cancel" },
    retries: 1,
    cancelOn: [
      {
        event: "knowledgebase/reindex.cancel",
        if: "async.data.kbId == event.data.kbId",
      },
    ],
    onFailure: async ({ event }) => {
      const { kbId } = event.data.event.data as { kbId?: string };
      if (kbId) {
        await db
          .update(knowledgebase)
          .set({ indexStatus: "stale", updatedAt: new Date() })
          .where(eq(knowledgebase.id, kbId));
        await db
          .update(kbDocument)
          .set({
            status: "failed",
            statusMessage: "Reindex failed before document could be processed.",
            updatedAt: new Date(),
          })
          .where(
            and(eq(kbDocument.kbId, kbId), eq(kbDocument.status, "pending")),
          );
      }
    },
    triggers: [{ event: "knowledgebase/reindex" }],
  },
  async ({ event, step }) => {
    const { kbId, userId } = event.data;

    // 1. Fetch KB and set status to indexing
    const docs = await step.run("mark-indexing-and-fetch-docs", async () => {
      const [kb] = await db
        .select()
        .from(knowledgebase)
        .where(
          and(eq(knowledgebase.id, kbId), eq(knowledgebase.userId, userId)),
        );

      if (!kb) throw new NonRetriableError(`Knowledge base ${kbId} not found`);

      await db
        .update(knowledgebase)
        .set({
          indexStatus: "indexing",
          lastIndexedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(knowledgebase.id, kbId));

      await db
        .update(kbDocument)
        .set({
          status: "pending",
          statusMessage: null,
          ingestSteps: createInitialIngestSteps({
            uploading: { status: "completed" },
          }),
          updatedAt: new Date(),
        })
        .where(eq(kbDocument.kbId, kbId));

      const documentRows = await db
        .select({ id: kbDocument.id })
        .from(kbDocument)
        .where(eq(kbDocument.kbId, kbId));

      return documentRows;
    });

    if (docs.length === 0) {
      await step.run("mark-ready-empty", async () => {
        await db
          .update(knowledgebase)
          .set({ indexStatus: "ready", updatedAt: new Date() })
          .where(eq(knowledgebase.id, kbId));
      });
      return { count: 0 };
    }

    // 2. Fan-out ingestion events for all documents
    const fanOutResult = await step.run("fan-out-doc-ingest", async () => {
      const [kb] = await db
        .select({ id: knowledgebase.id })
        .from(knowledgebase)
        .where(eq(knowledgebase.id, kbId));

      if (!kb) {
        log.info(
          "Knowledge base {kbId} deleted concurrently; skipping reindex fan-out",
          {
            kbId,
            userId,
          },
        );
        return { dispatched: 0, cancelled: true };
      }

      const events = docs.map((doc) => ({
        id: `${event.id}:${doc.id}`,
        name: "knowledgebase/document.ingest" as const,
        data: { documentId: doc.id, userId, kbId },
      }));

      await inngest.send(events);
      return { dispatched: docs.length, cancelled: false };
    });

    if (fanOutResult?.cancelled) {
      return { dispatched: 0 };
    }

    log.info("Dispatched {count} document ingestion jobs for KB {kbId}", {
      count: docs.length,
      kbId,
      userId,
    });

    return { dispatched: docs.length };
  },
);
