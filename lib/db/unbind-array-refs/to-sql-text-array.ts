import { sql } from "drizzle-orm";

/**
 * Builds a bound `ARRAY[...]::text[]` SQL expression for safe Postgres array
 * membership and overlap operations across Drizzle and node-postgres.
 */
export function toSqlTextArray(ids: readonly string[]) {
  if (ids.length === 0) {
    return sql`'{}'::text[]`;
  }
  return sql`ARRAY[${sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;
}
