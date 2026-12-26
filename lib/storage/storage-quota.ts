import { sql } from "drizzle-orm";
import { cache } from "react";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import type { DbTransaction } from "@/types/db/db-transaction";
import type { DbExecutor } from "@/types/lib/storage/storage-quota";
import type { StorageQuota } from "@/types/settings/storage-stats";

export const BYTES_PER_MB = 1024 * 1024;

export const STORAGE_LIMIT_MESSAGE =
  "Storage limit reached. Free up space in Settings > Storage.";

// ponytail: per-user advisory lock + live SQL summation (ceilings: ~50 uploads/sec per user, ~100k rows per user);
// upgrade path: trigger-maintained counter or quota ledger table.
/**
 * Builds the PostgreSQL transaction-scoped advisory lock query for a user's storage quota.
 *
 * @param userId - Target user ID
 * @returns Drizzle SQL fragment acquiring the advisory lock
 */
function userStorageLockSql(userId: string) {
  return sql`SELECT pg_advisory_xact_lock(hashtext(${`user_storage_quota:${userId}`}))`;
}

/**
 * Builds the SQL query summing deduplicated attachment bytes and KB document bytes for a user.
 *
 * @param userId - Target user ID
 * @returns Drizzle SQL fragment returning `used_bytes`
 */
function userUsedBytesSql(userId: string) {
  return sql`
    SELECT (
      COALESCE(
        (SELECT SUM(dedup.size)::bigint FROM (
          SELECT DISTINCT ON ("attachment"."key") "attachment"."size" AS size
          FROM "attachment"
          WHERE "attachment"."user_id" = ${userId}
          ORDER BY "attachment"."key", "attachment"."size" DESC
        ) AS dedup),
        0
      ) +
      COALESCE(
        (SELECT SUM("kb_document"."size")::bigint
         FROM "kb_document"
         WHERE "kb_document"."user_id" = ${userId}),
        0
      )
    )::bigint AS used_bytes
  `;
}

/**
 * Returns the configured per-user storage cap in bytes (binary MiB),
 * or `null` when unlimited (`MAX_STORAGE_MB` unset/blank).
 */
export function getMaxStorageBytes(): number | null {
  return env.MAX_STORAGE_MB ? env.MAX_STORAGE_MB * BYTES_PER_MB : null;
}

/**
 * Sums deduplicated physical `attachment` bytes and all `kb_document` bytes
 * for a single user directly in PostgreSQL.
 */
export async function getUserStorageUsedBytes(
  userId: string,
  executor: DbExecutor = db,
): Promise<number> {
  const result = await executor.execute(userUsedBytesSql(userId));
  const raw = (result.rows[0] as { used_bytes?: unknown } | undefined)
    ?.used_bytes;
  const num = Number(raw ?? 0);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

/**
 * Computes a user's current storage usage, configured limit, percentage used, and full flag.
 *
 * @param userId - Target user ID
 * @param executor - Database client or active transaction
 * @returns Computed storage quota snapshot
 */
async function computeUserStorageQuota(
  userId: string,
  executor: DbExecutor,
): Promise<StorageQuota> {
  const maxBytes = getMaxStorageBytes();
  const usedBytes = await getUserStorageUsedBytes(userId, executor);
  if (maxBytes === null) {
    return {
      usedBytes,
      maxBytes: null,
      percentUsed: 0,
      isFull: false,
    };
  }

  return {
    usedBytes,
    maxBytes,
    percentUsed: Math.min(100, (usedBytes / maxBytes) * 100),
    isFull: usedBytes >= maxBytes,
  };
}

const getCachedUserStorageQuota = cache((userId: string) =>
  computeUserStorageQuota(userId, db),
);

/**
 * Returns the per-user storage quota snapshot, including live physical `usedBytes`
 * even when `MAX_STORAGE_MB` is unset (`maxBytes: null`).
 * Deduplicates default-executor reads per user within a single React Server Component render pass.
 */
export async function getUserStorageQuota(
  userId: string,
  executor?: DbExecutor,
): Promise<StorageQuota> {
  if (executor !== undefined && executor !== db) {
    return computeUserStorageQuota(userId, executor);
  }
  return getCachedUserStorageQuota(userId);
}

/**
 * Returns `true` when per-user storage is configured and at or above capacity.
 * Short-circuits with zero DB queries when `MAX_STORAGE_MB` is unset.
 */
export async function isUserStorageFull(
  userId: string,
  executor: DbExecutor = db,
): Promise<boolean> {
  if (getMaxStorageBytes() === null) {
    return false;
  }
  const quota = await getUserStorageQuota(userId, executor);
  return quota.isFull;
}

/**
 * SQL subquery yielding `user_id` values whose deduplicated physical `attachment`
 * bytes plus `kb_document` bytes meet or exceed `maxBytes`.
 * Keeps the quota calculation single-sourced for set-based filters (e.g. cron dispatch).
 */
export function fullStorageUserIdsSql(maxBytes: number) {
  return sql`
    SELECT user_id
    FROM (
      SELECT dedup.user_id, dedup.size AS bytes
      FROM (
        SELECT DISTINCT ON ("attachment"."user_id", "attachment"."key")
          "attachment"."user_id" AS user_id,
          "attachment"."size" AS size
        FROM "attachment"
        ORDER BY "attachment"."user_id", "attachment"."key", "attachment"."size" DESC
      ) AS dedup
      UNION ALL
      SELECT "kb_document"."user_id" AS user_id, "kb_document"."size" AS bytes
      FROM "kb_document"
    ) AS all_bytes
    GROUP BY user_id
    HAVING SUM(bytes)::bigint >= ${maxBytes}
  `;
}

/**
 * Acquires the per-user storage advisory lock inside an active transaction and
 * verifies `usedBytes + incomingBytes <= maxBytes`. Always returns `true`
 * without locking when `MAX_STORAGE_MB` is unset.
 */
export async function lockAndCheckUserStorage(
  tx: DbTransaction,
  userId: string,
  incomingBytes: number,
): Promise<boolean> {
  const maxBytes = getMaxStorageBytes();
  if (maxBytes === null) {
    return true;
  }

  await tx.execute(userStorageLockSql(userId));
  const usedBytes = await getUserStorageUsedBytes(userId, tx);
  return usedBytes + incomingBytes <= maxBytes;
}
