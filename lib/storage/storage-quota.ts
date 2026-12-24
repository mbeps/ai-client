import { sql } from "drizzle-orm";
import { cache } from "react";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import type { GlobalStorageQuota } from "@/types/settings/storage-stats";

export type DbExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const BYTES_PER_MB = 1024 * 1024;

export const STORAGE_LIMIT_MESSAGE =
  "App-wide storage limit reached. Free up space in Settings > Storage.";

// ponytail: global advisory lock + live SQL summation (ceilings: ~50 uploads/sec, ~100k rows);
// upgrade path: trigger-maintained counter or quota ledger table.
const GLOBAL_STORAGE_LOCK_SQL = sql`SELECT pg_advisory_xact_lock(hashtext('global_storage_quota'))`;

const GLOBAL_USED_BYTES_SQL = sql`
  SELECT (
    COALESCE(
      (SELECT SUM(dedup.size)::bigint FROM (
        SELECT DISTINCT ON ("attachment"."key") "attachment"."size" AS size
        FROM "attachment"
        ORDER BY "attachment"."key", "attachment"."size" DESC
      ) AS dedup),
      0
    ) +
    COALESCE(
      (SELECT SUM("kb_document"."size")::bigint FROM "kb_document"),
      0
    )
  )::bigint AS used_bytes
`;

/**
 * Returns the configured app-wide storage cap in bytes (binary MiB),
 * or `null` when unlimited (`MAX_STORAGE_MB` unset/blank).
 */
export function getMaxStorageBytes(): number | null {
  return env.MAX_STORAGE_MB ? env.MAX_STORAGE_MB * BYTES_PER_MB : null;
}

/**
 * Sums deduplicated physical `attachment` bytes and all `kb_document` bytes
 * across all users directly in PostgreSQL.
 */
export async function getGlobalStorageUsedBytes(
  executor: DbExecutor = db,
): Promise<number> {
  const result = await executor.execute(GLOBAL_USED_BYTES_SQL);
  const raw = (result.rows[0] as { used_bytes?: unknown } | undefined)
    ?.used_bytes;
  const num = Number(raw ?? 0);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

async function computeGlobalStorageQuota(
  executor: DbExecutor,
): Promise<GlobalStorageQuota> {
  const maxBytes = getMaxStorageBytes();
  const usedBytes = await getGlobalStorageUsedBytes(executor);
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

const getCachedGlobalStorageQuota = cache(() => computeGlobalStorageQuota(db));

/**
 * Returns the app-wide storage quota snapshot, including live physical `usedBytes`
 * even when `MAX_STORAGE_MB` is unset (`maxBytes: null`).
 * Deduplicates default-executor reads within a single React Server Component render pass.
 */
export async function getGlobalStorageQuota(
  executor?: DbExecutor,
): Promise<GlobalStorageQuota> {
  if (executor !== undefined && executor !== db) {
    return computeGlobalStorageQuota(executor);
  }
  return getCachedGlobalStorageQuota();
}

/**
 * Returns `true` when global storage is configured and at or above capacity.
 * Short-circuits with zero DB queries when `MAX_STORAGE_MB` is unset.
 */
export async function isGlobalStorageFull(
  executor: DbExecutor = db,
): Promise<boolean> {
  if (getMaxStorageBytes() === null) {
    return false;
  }
  const quota = await getGlobalStorageQuota(executor);
  return quota.isFull;
}

/**
 * Acquires the global storage advisory lock inside an active transaction and
 * verifies `usedBytes + incomingBytes <= maxBytes`. Always returns `true`
 * without locking when `MAX_STORAGE_MB` is unset.
 */
export async function lockAndCheckGlobalStorage(
  tx: DbTransaction,
  incomingBytes: number,
): Promise<boolean> {
  const maxBytes = getMaxStorageBytes();
  if (maxBytes === null) {
    return true;
  }

  await tx.execute(GLOBAL_STORAGE_LOCK_SQL);
  const usedBytes = await getGlobalStorageUsedBytes(tx);
  return usedBytes + incomingBytes <= maxBytes;
}
