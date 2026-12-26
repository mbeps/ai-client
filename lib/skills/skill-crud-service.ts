import { and, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/array-overlaps-sql";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/remove-ids-from-array-sql";
import { unbindWorkflowNodeJsonArray } from "@/lib/db/unbind-array-refs/unbind-workflow-node-json-array";
import { whereOwner } from "@/lib/db/where-owner";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { assertNameAvailable } from "@/lib/skills/skill-name-availability";
import { resolveSkillRow } from "@/lib/skills/skill-service";
import type { createSkillSchema } from "@/schemas/skill/skill";
import {
  assertSkillBodyWithinBudget,
  assertSkillBundleWithinBudget,
} from "@/schemas/skill/skill-file";
import type { DbTransaction } from "@/types/db/db-transaction";
import type { UpdateSkillInput } from "@/types/schemas/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";

/**
 * Fetches every skill owned by the user, most recently updated first.
 *
 * @param userId - User identifier
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function listSkillsForUser(userId: string): Promise<SkillRow[]> {
  const [ownRows, sharedRows] = await Promise.all([
    db
      .select()
      .from(skill)
      .where(eq(skill.userId, userId))
      .orderBy(desc(skill.updatedAt)) as Promise<SkillRow[]>,
    listSharedRows("skill", userId),
  ]);

  return [
    ...ownRows,
    ...sharedRows.map(({ entity, access }) => ({
      ...entity,
      access,
    })),
  ].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

/**
 * Fetches a single skill owned by the user, or `null`.
 *
 * @param userId - User identifier
 * @param idOrName - Target id or name
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function getSkillForUser(
  userId: string,
  idOrName: string,
): Promise<SkillRow | null> {
  return resolveSkillRow(userId, idOrName);
}

/**
 * Deduplicates an optional array of IDs while preserving insertion order.
 *
 * @param ids - Optional ID list
 * @returns Deduplicated array, or `undefined` when input is `undefined`
 */
function dedupeIds(ids: string[] | undefined): string[] | undefined {
  return ids ? [...new Set(ids)] : undefined;
}

/**
 * Verifies that every referenced project and agent ID belongs to `userId`.
 * Throws `NOT_FOUND` when any ID is missing or owned by another user.
 */
async function assertScopedEntityOwnership(
  userId: string,
  projectIds: string[] | undefined,
  agentIds: string[] | undefined,
): Promise<void> {
  if (projectIds && projectIds.length > 0) {
    const owned = await db
      .select({ id: project.id })
      .from(project)
      .where(whereOwner(project, projectIds, userId));
    if (owned.length !== projectIds.length) {
      throw new AppException({
        code: ERROR_CODE.NOT_FOUND,
        message: "One or more projects not found",
      });
    }
  }

  if (agentIds && agentIds.length > 0) {
    const owned = await db
      .select({ id: agent.id })
      .from(agent)
      .where(whereOwner(agent, agentIds, userId));
    if (owned.length !== agentIds.length) {
      throw new AppException({
        code: ERROR_CODE.NOT_FOUND,
        message: "One or more agents not found",
      });
    }
  }
}

/**
 * Creates a skill for the user, rejecting a slug the user already holds.
 *
 * @param userId - User identifier
 * @param data - Target data
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function createSkillForUser(
  userId: string,
  data: z.input<typeof createSkillSchema>,
): Promise<SkillRow> {
  const projectIds = dedupeIds(data.projectIds) ?? [];
  const agentIds = dedupeIds(data.agentIds) ?? [];
  await assertScopedEntityOwnership(userId, projectIds, agentIds);

  const nameRes = await assertNameAvailable(userId, data.name);
  if (!nameRes.ok) {
    throw new AppException(nameRes.error);
  }
  assertSkillBodyWithinBudget(data.content);
  if (data.files) {
    assertSkillBundleWithinBudget(data.files);
  }

  const [row] = await db
    .insert(skill)
    .values({
      userId,
      name: data.name,
      displayName: data.displayName,
      description: data.description,
      content: data.content,
      files: data.files ?? [],
      enabled: data.enabled ?? true,
      projectIds,
      agentIds,
    })
    .returning();

  return row as SkillRow;
}

/**
 * Applies a partial update to a skill owned by the user. Returns `null` when the skill is missing or owned by someone else.
 *
 * @param userId - User identifier
 * @param idOrName - Target id or name
 * @param data - Target data
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function updateSkillForUser(
  userId: string,
  idOrName: string,
  data: UpdateSkillInput,
): Promise<SkillRow | null> {
  const projectIds = dedupeIds(data.projectIds);
  const resolvedAgentIds = dedupeIds(data.agentIds);
  await assertScopedEntityOwnership(userId, projectIds, resolvedAgentIds);

  if (data.content !== undefined) {
    assertSkillBodyWithinBudget(data.content);
  }

  if (data.files !== undefined) {
    assertSkillBundleWithinBudget(data.files);
  }

  return db.transaction(async (tx) => {
    const existing = await resolveSkillRow(userId, idOrName, tx, true);
    if (!existing) return null;

    if (data.name) {
      const nameRes = await assertNameAvailable(
        userId,
        data.name,
        existing.id,
        tx,
      );
      if (!nameRes.ok) {
        throw new AppException(nameRes.error);
      }
    }

    const [row] = await tx
      .update(skill)
      .set({
        ...(data.name ? { name: data.name } : {}),
        ...(data.displayName ? { displayName: data.displayName } : {}),
        ...(data.description ? { description: data.description } : {}),
        ...(data.content !== undefined ? { content: data.content } : {}),
        ...(data.files !== undefined ? { files: data.files } : {}),
        ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
        ...(projectIds !== undefined ? { projectIds } : {}),
        ...(resolvedAgentIds !== undefined
          ? { agentIds: resolvedAgentIds }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(skill.id, existing.id), eq(skill.userId, userId)))
      .returning();

    return (row as SkillRow) ?? null;
  });
}

/**
 * Removes deleted skill IDs from agent and project references inside a transaction.
 *
 * @param tx - Active database transaction
 * @param userId - Authenticated user ID
 * @param deletedIds - Deleted skill IDs to unbind
 */
async function unbindSkillRefs(
  tx: DbTransaction,
  userId: string,
  deletedIds: string[],
): Promise<void> {
  await Promise.all([
    tx
      .update(agent)
      .set({ skillIds: removeIdsFromArraySql(agent.skillIds, deletedIds) })
      .where(
        and(
          eq(agent.userId, userId),
          arrayOverlapsSql(agent.skillIds, deletedIds),
        ),
      ),
    tx
      .update(project)
      .set({
        skillIds: removeIdsFromArraySql(project.skillIds, deletedIds),
      })
      .where(
        and(
          eq(project.userId, userId),
          arrayOverlapsSql(project.skillIds, deletedIds),
        ),
      ),
    tx
      .update(workflow)
      .set({
        skillIds: removeIdsFromArraySql(workflow.skillIds, deletedIds),
      })
      .where(
        and(
          eq(workflow.userId, userId),
          arrayOverlapsSql(workflow.skillIds, deletedIds),
        ),
      ),
    unbindWorkflowNodeJsonArray(tx, userId, "skillIds", deletedIds),
  ]);
}

/**
 * Batch-deletes multiple skills by UUID owned by the user in a single transaction.
 *
 * @param userId - User identifier
 * @param ids - Skill UUIDs to delete
 * @returns The deleted row count
 */
export async function deleteSkillsForUser(
  userId: string,
  ids: string[],
): Promise<{ deletedCount: number }> {
  if (ids.length === 0) return { deletedCount: 0 };

  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(skill)
      .where(whereOwner(skill, ids, userId))
      .returning({ id: skill.id });

    if (deleted.length === 0) {
      return { deletedCount: 0 };
    }

    await unbindSkillRefs(
      tx,
      userId,
      deleted.map((r) => r.id),
    );

    return { deletedCount: deleted.length };
  });
}
