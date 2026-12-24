"use server";

import { eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import { categorizeStorageFile } from "@/lib/storage/categorize-file";
import {
  resolveAttachmentSource,
  STALE_UNLINKED_MAX_AGE_MS,
} from "@/lib/storage/storage-helpers";
import { getGlobalStorageQuota } from "@/lib/storage/storage-quota";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type {
  StorageBucketTotals,
  StorageFileCategory,
  StorageKnowledgebaseUsage,
  StorageSource,
  StorageSummary,
} from "@/types/settings/storage-stats";

const TOP_KB_LIMIT = 5;

function toNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function emptyBuckets<K extends string>(
  keys: readonly K[],
): Record<K, StorageBucketTotals> {
  return Object.fromEntries(
    keys.map((key) => [key, { count: 0, bytes: 0 }]),
  ) as Record<K, StorageBucketTotals>;
}

/**
 * Aggregates a user's S3-backed storage usage strictly from indexed PostgreSQL
 * columns (`attachment` and `kb_document`), avoiding `s3.listObjectsV2` calls
 * in the request path.
 *
 * Computes both logical `totalBytes` (sum of all row sizes) and `uniqueBytes`
 * (deduplicating cloned attachment rows that share the same S3 `key`).
 *
 * ponytail: aggregates rows in Node memory (ceiling: ~25k rows per user);
 * upgrade path: SQL `GROUP BY` / `SUM` aggregates.
 */
export const getStorageSummary = defineAction(
  async (): Promise<Result<StorageSummary, CommonError>> => {
    const session = await requireSession();
    const userId = session.user.id;
    const staleCutoff = new Date(Date.now() - STALE_UNLINKED_MAX_AGE_MS);

    const [attachmentRows, [uniqueRow], kbDocRows, quota] = await Promise.all([
      db
        .select({
          name: attachment.name,
          mimeType: attachment.mimeType,
          size: attachment.size,
          messageId: attachment.messageId,
          workflowRunId: attachment.workflowRunId,
          createdAt: attachment.createdAt,
        })
        .from(attachment)
        .where(eq(attachment.userId, userId)),
      db
        .select({
          uniqueBytes: sql<string>`coalesce(sum(dedup.size), 0)`,
        })
        .from(
          sql`(select distinct on (${attachment.key}) ${attachment.size} as size from ${attachment} where ${attachment.userId} = ${userId} order by ${attachment.key}, ${attachment.size} desc) as dedup`,
        ),
      db
        .select({
          kbId: kbDocument.kbId,
          kbName: knowledgebase.name,
          name: kbDocument.name,
          mimeType: kbDocument.mimeType,
          size: kbDocument.size,
          status: kbDocument.status,
        })
        .from(kbDocument)
        .innerJoin(knowledgebase, eq(kbDocument.kbId, knowledgebase.id))
        .where(eq(kbDocument.userId, userId)),
      getGlobalStorageQuota(),
    ]);

    const bySource = emptyBuckets<StorageSource>([
      "chat",
      "workflow",
      "kb",
      "unlinked",
    ]);
    const byCategory = emptyBuckets<StorageFileCategory>([
      "image",
      "pdf",
      "document",
      "spreadsheet",
      "other",
    ]);

    let staleUnlinkedCount = 0;
    let staleUnlinkedBytes = 0;
    let attachmentLogicalBytes = 0;

    for (const row of attachmentRows) {
      const size = Math.max(0, toNumber(row.size));
      const source = resolveAttachmentSource(row.messageId, row.workflowRunId);
      const category = categorizeStorageFile(row.mimeType, row.name);

      attachmentLogicalBytes += size;
      bySource[source].count += 1;
      bySource[source].bytes += size;
      byCategory[category].count += 1;
      byCategory[category].bytes += size;

      if (source === "unlinked" && row.createdAt < staleCutoff) {
        staleUnlinkedCount += 1;
        staleUnlinkedBytes += size;
      }
    }

    const kbMap = new Map<string, StorageKnowledgebaseUsage>();
    let failedKbDocCount = 0;
    let failedKbDocBytes = 0;
    let kbBytes = 0;

    for (const row of kbDocRows) {
      const size = Math.max(0, toNumber(row.size));
      const category = categorizeStorageFile(row.mimeType, row.name);

      kbBytes += size;
      bySource.kb.count += 1;
      bySource.kb.bytes += size;
      byCategory[category].count += 1;
      byCategory[category].bytes += size;

      if (row.status === "failed") {
        failedKbDocCount += 1;
        failedKbDocBytes += size;
      }

      const existing = kbMap.get(row.kbId);
      if (existing) {
        existing.count += 1;
        existing.bytes += size;
      } else {
        kbMap.set(row.kbId, {
          id: row.kbId,
          name: row.kbName,
          count: 1,
          bytes: size,
        });
      }
    }

    const topKnowledgebases = [...kbMap.values()]
      .sort((a, b) => b.bytes - a.bytes || b.count - a.count)
      .slice(0, TOP_KB_LIMIT);

    const totalBytes = attachmentLogicalBytes + kbBytes;
    const uniqueAttachmentBytes = toNumber(uniqueRow?.uniqueBytes);
    const uniqueBytes = Math.min(totalBytes, uniqueAttachmentBytes + kbBytes);

    return ok({
      totalBytes,
      uniqueBytes,
      totalFiles: attachmentRows.length + kbDocRows.length,
      bySource,
      byCategory,
      topKnowledgebases,
      cleanup: {
        staleUnlinkedCount,
        staleUnlinkedBytes,
        failedKbDocCount,
        failedKbDocBytes,
      },
      quota,
    });
  },
  { allowWhenStorageFull: true },
);
