import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { UpdateTx } from "@/lib/db/unbind-array-refs/types/update-tx";

/**
 * Strips tool entries whose `split_part(x, ':', 1)` matches any ID in `serverIds`
 * from a nullable `tools` `text[]` column, preserving `NULL` tri-state semantics.
 */
export async function unbindToolPrefixesFromArrayColumn(
  tx: UpdateTx,
  table: PgTable & { tools: AnyPgColumn; userId: AnyPgColumn },
  serverIds: string[],
  userId?: string,
): Promise<void> {
  if (serverIds.length === 0) return;
  const pgArray = toSqlTextArray(serverIds);
  const conditions = [
    isNotNull(table.tools),
    sql`EXISTS (SELECT 1 FROM unnest(${table.tools}) AS x WHERE split_part(x, ':', 1) = ANY(${pgArray}))`,
  ];
  if (userId) {
    conditions.push(eq(table.userId, userId));
  }

  await tx
    .update(table)
    .set({
      tools: sql`ARRAY(SELECT x FROM unnest(${table.tools}) AS x WHERE NOT (split_part(x, ':', 1) = ANY(${pgArray})))`,
    })
    .where(and(...conditions));
}
