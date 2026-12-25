import { and, inArray, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { accessibleWhere } from "@/lib/permissions/accessible-where";

/**
 * Returns the subset of `targetKbIds` that `userId` may use (owned, shared with
 * `user`+ role, or explicitly pre-authorized via parent entity config).
 */
export async function filterAccessibleKbIds(
  userId: string,
  targetKbIds: string[],
  trustedConfigKbIds?: readonly string[],
): Promise<string[]> {
  const uniqueIds = [...new Set(targetKbIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const accessFilter =
    trustedConfigKbIds && trustedConfigKbIds.length > 0
      ? sql`(${accessibleWhere("knowledgebase", userId, "use")} or ${inArray(knowledgebase.id, [...trustedConfigKbIds])})`
      : accessibleWhere("knowledgebase", userId, "use");
  const rows = await db
    .select({ id: knowledgebase.id })
    .from(knowledgebase)
    .where(and(inArray(knowledgebase.id, uniqueIds), accessFilter));
  const allowed = new Set(rows.map((r) => r.id));
  return uniqueIds.filter((id) => allowed.has(id));
}
