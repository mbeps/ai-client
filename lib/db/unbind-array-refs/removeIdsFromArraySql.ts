import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Builds a SQL expression that strips `ids` from a `text[]` column via `unnest`.
 */
export function removeIdsFromArraySql(column: AnyPgColumn, ids: string[]) {
  const pgArray = toSqlTextArray(ids);
  return sql`ARRAY(SELECT x FROM unnest(${column}) AS x WHERE x != ALL(${pgArray}))`;
}
