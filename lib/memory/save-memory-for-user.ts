import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { project } from "@/drizzle/schemas/project-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isMemoryEnabledForUser } from "@/lib/memory/is-memory-enabled-for-user";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { MAX_USER_MEMORIES } from "@/schemas/memory/memory";
import type { CommonError } from "@/types/error/common-error";
import type { Memory } from "@/types/memory/memory";
import type { Result } from "@/types/result";

/**
 * Saves a new user or project memory in PostgreSQL, or refreshes `updatedAt` if
 * an identical memory already exists in the same `(userId, projectId)` scope
 * (case-insensitive deduplication). Serialized per scope via advisory lock inside
 * a transaction with a 500-row cap per scope.
 *
 * @param userId - ID of the owning user
 * @param content - Text memory content
 * @param projectId - Optional owning project ID; null/undefined saves as global memory
 * @returns Result wrapping the persisted Memory object
 * @author Maruf Bepary
 */
export async function saveMemoryForUser(
  userId: string,
  content: string,
  projectId?: string | null,
): Promise<Result<Memory, CommonError>> {
  if (!(await isMemoryEnabledForUser(userId))) {
    return fail({
      code: ERROR_CODE.FORBIDDEN,
      message: "Memory is disabled for this user",
    });
  }

  const normalizedProjectId = projectId ?? null;
  const scopeKey = normalizedProjectId ?? "global";
  const scopeCondition = normalizedProjectId
    ? eq(userMemory.projectId, normalizedProjectId)
    : isNull(userMemory.projectId);
  const trimmed = content.trim();

  return db.transaction(async (tx) => {
    if (normalizedProjectId) {
      const [ownedProject] = await tx
        .select({ id: project.id, memoryEnabled: project.memoryEnabled })
        .from(project)
        .where(
          and(eq(project.id, normalizedProjectId), eq(project.userId, userId)),
        )
        .limit(1);

      if (!ownedProject) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Project not found",
        });
      }

      if (ownedProject.memoryEnabled === false) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Memory is disabled for this project",
        });
      }
    }

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('user_memory:' || ${userId} || ':' || ${scopeKey}))`,
    );

    const [existing] = await tx
      .select()
      .from(userMemory)
      .where(
        and(
          eq(userMemory.userId, userId),
          scopeCondition,
          sql`lower(${userMemory.content}) = lower(${trimmed})`,
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await tx
        .update(userMemory)
        .set({ updatedAt: new Date() })
        .where(eq(userMemory.id, existing.id))
        .returning();

      return ok({
        id: existing.id,
        userId: existing.userId,
        projectId: existing.projectId ?? null,
        content: existing.content,
        createdAt: new Date(existing.createdAt),
        updatedAt: new Date(updated?.updatedAt ?? existing.updatedAt),
        deduplicated: true,
      });
    }

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(userMemory)
      .where(and(eq(userMemory.userId, userId), scopeCondition));

    if ((countRow?.count ?? 0) >= MAX_USER_MEMORIES) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Maximum of ${MAX_USER_MEMORIES} saved memories reached`,
      });
    }

    const [inserted] = await tx
      .insert(userMemory)
      .values({
        userId,
        projectId: normalizedProjectId,
        content: trimmed,
      })
      .onConflictDoNothing()
      .returning();

    if (!inserted) {
      const [conflicting] = await tx
        .select()
        .from(userMemory)
        .where(
          and(
            eq(userMemory.userId, userId),
            scopeCondition,
            sql`lower(${userMemory.content}) = lower(${trimmed})`,
          ),
        )
        .limit(1);

      if (!conflicting) {
        return fail({
          code: ERROR_CODE.CONFLICT,
          message: "A matching memory already exists",
        });
      }

      return ok({
        id: conflicting.id,
        userId: conflicting.userId,
        projectId: conflicting.projectId ?? null,
        content: conflicting.content,
        createdAt: new Date(conflicting.createdAt),
        updatedAt: new Date(conflicting.updatedAt),
        deduplicated: true,
      });
    }

    return ok({
      id: inserted.id,
      userId: inserted.userId,
      projectId: inserted.projectId ?? null,
      content: inserted.content,
      createdAt: new Date(inserted.createdAt),
      updatedAt: new Date(inserted.updatedAt),
      deduplicated: false,
    });
  });
}
