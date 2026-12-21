import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";

/**
 * Builds a SQL predicate checking whether a `text[]` column overlaps `ids`.
 */
export function arrayOverlapsSql(column: AnyPgColumn, ids: string[]) {
  const pgArray = toSqlTextArray(ids);
  return sql`${column} && ${pgArray}`;
}
