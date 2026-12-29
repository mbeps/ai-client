import { and, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";

const log = getLogger(["app", "inngest", "sweep-orphan-attachments"]);

const ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const ORPHAN_BATCH_LIMIT = 500;

async function findOrphanCandidates() {
  const cutoff = new Date(Date.now() - ORPHAN_MAX_AGE_MS);

  return db
    .select({ id: attachment.id, key: attachment.key })
    .from(attachment)
    .where(
      and(
        isNull(attachment.messageId),
        isNull(attachment.workflowRunId),
        lt(attachment.createdAt, cutoff),
      ),
    )
    .limit(ORPHAN_BATCH_LIMIT);
}

async function deleteStagedRows(ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .delete(attachment)
    .where(
      and(
        inArray(attachment.id, ids),
        isNull(attachment.messageId),
        isNull(attachment.workflowRunId),
      ),
    )
    .returning({ id: attachment.id, key: attachment.key });
}

async function sweepKeys(keys: string[]) {
  if (keys.length === 0) return 0;
  const result = await sweepOrphanedAttachmentKeys(keys);
  if (result.failed.length > 0) {
    throw new Error("Some orphan attachment objects could not be deleted");
  }
  return result.deleted.length;
}

/** Scheduled Inngest cron job that cleans up unlinked staged attachments older than 24 hours. */
export const sweepOrphanAttachments = inngest.createFunction(
  {
    id: "sweep-orphan-attachments",
    triggers: [{ cron: "0 3 * * *" }],
  },
  async ({ step }) => {
    // Capture keys before the DELETE step so a crash after commit cannot lose
    // the only candidate list. Reference counts are rechecked before every S3 retry.
    const candidates = await step.run(
      "capture-stale-attachment-candidates",
      findOrphanCandidates,
    );
    const deleted = await step.run("delete-stale-attachment-rows", () =>
      deleteStagedRows(candidates.map((row) => row.id)),
    );
    const sweptKeyCount = await step.run(
      "sweep-unreferenced-attachment-objects",
      () => sweepKeys(candidates.map((row) => row.key)),
    );
    log.info("Swept stale orphan attachments", {
      deletedCount: deleted.length,
      sweptKeyCount,
    });
    return { deletedCount: deleted.length, sweptKeyCount };
  },
);
