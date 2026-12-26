import { and, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { skill } from "@/drizzle/schemas/skill-schema";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import type { SkillRow } from "@/types/skill/skill-row";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves a skill by uuid or slug. Read lookups include shared skills the user
 * can read (preferring owned skills on slug collisions), while `forUpdate` write
 * locks remain strictly owner-scoped. Returns `null` when missing or inaccessible.
 *
 * @param userId - User identifier
 * @param idOrName - Target id or name
 * @param executor - Optional database or transaction client
 * @param forUpdate - Whether to acquire a row-level lock (FOR UPDATE)
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function resolveSkillRow(
  userId: string,
  idOrName: string,
  executor: Pick<typeof db, "select"> = db,
  forUpdate = false,
): Promise<SkillRow | null> {
  const byId = UUID_PATTERN.test(idOrName);
  const accessCondition = forUpdate
    ? eq(skill.userId, userId)
    : accessibleWhere("skill", userId, "read");
  const baseQuery = executor
    .select()
    .from(skill)
    .where(
      and(
        accessCondition,
        byId ? eq(skill.id, idOrName) : eq(skill.name, idOrName),
      ),
    );

  const orderedQuery =
    !forUpdate && !byId
      ? baseQuery.orderBy(
          sql`case when ${skill.userId} = ${userId} then 0 else 1 end`,
        )
      : baseQuery;

  const [row] = await (forUpdate
    ? orderedQuery.for("update")
    : orderedQuery
  ).limit(1);

  return (row as SkillRow) ?? null;
}
