import { and, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";

const log = getLogger(["app", "inngest", "sweep-orphan-attachments"]);

const ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const ORPHAN_BATCH_LIMIT = 500;

/**
 * Deletes stale staged attachment rows left behind by hard process crashes
 * (no linked message or workflow run and older than 24 hours) and sweeps their S3 objects.
 */
export async function runSweepOrphanAttachments(): Promise<{
  deletedCount: number;
  sweptKeyCount: number;
}> {
  const cutoff = new Date(Date.now() - ORPHAN_MAX_AGE_MS);

  const staleRows = await db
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

  if (staleRows.length === 0) {
    return { deletedCount: 0, sweptKeyCount: 0 };
  }

  const ids = staleRows.map((row) => row.id);
  const uniqueKeys = [...new Set(staleRows.map((row) => row.key))];

  await db
    .delete(attachment)
    .where(
      and(
        inArray(attachment.id, ids),
        isNull(attachment.messageId),
        isNull(attachment.workflowRunId),
      ),
    );

  await sweepOrphanedAttachmentKeys(uniqueKeys);

  log.info("Swept stale orphan attachments", {
    deletedCount: ids.length,
    sweptKeyCount: uniqueKeys.length,
  });

  return { deletedCount: ids.length, sweptKeyCount: uniqueKeys.length };
}

/** Scheduled Inngest cron job that cleans up unlinked staged attachments older than 24 hours. */
export const sweepOrphanAttachments = inngest.createFunction(
  {
    id: "sweep-orphan-attachments",
    triggers: [{ cron: "0 3 * * *" }],
  },
  async ({ step }) => {
    return step.run("sweep-stale-attachments", () =>
      runSweepOrphanAttachments(),
    );
  },
);
