import { inArray, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { getLogger } from "@/lib/logger";
import { deleteObjects } from "@/lib/storage/delete-object";

const log = getLogger(["app", "storage", "sweep"]);

/**
 * Deletes S3 objects for attachment keys that are no longer referenced by any
 * `attachment` row. Keys may be shared across cloned rows (see
 * `cloneAttachmentsBatch`), so a key is only deleted when its reference count
 * drops to zero. Best-effort: failures are logged and never thrown — a leaked
 * blob is recoverable, a wrongly deleted blob is data loss.
 *
 * @param keys - Attachment S3 keys to sweep.
 */
export async function sweepOrphanedAttachmentKeys(keys: string[]) {
  const uniqueKeys = [...new Set(keys)];
  if (uniqueKeys.length === 0) return { deleted: [], retained: [], failed: [] };

  try {
    const counts = await db
      .select({ key: attachment.key, count: sql<number>`count(*)::int` })
      .from(attachment)
      .where(inArray(attachment.key, uniqueKeys))
      .groupBy(attachment.key);

    const referenced = new Set(counts.map((c) => c.key));
    const orphans = uniqueKeys.filter((k) => !referenced.has(k));

    if (orphans.length === 0)
      return { deleted: [], retained: uniqueKeys, failed: [] };
    const deleted = await deleteObjects(orphans, 10);
    return {
      ...deleted,
      retained: uniqueKeys.filter((key) => referenced.has(key)),
    };
  } catch {
    log.error("Failed to count attachment references for S3 sweep");
    return { deleted: [], retained: [], failed: uniqueKeys };
  }
}
