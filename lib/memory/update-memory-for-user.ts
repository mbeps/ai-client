import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Memory } from "@/types/memory/memory";
import type { Result } from "@/types/result";

/**
 * Updates an existing memory in PostgreSQL after verifying no case-insensitive
 * duplicate exists within the memory's existing `(userId, projectId)` scope.
 *
 * @param userId - ID of the owning user
 * @param id - Memory UUID
 * @param content - New memory content
 * @returns Result wrapping the updated Memory object
 * @author Maruf Bepary
 */
export async function updateMemoryForUser(
  userId: string,
  id: string,
  content: string,
): Promise<Result<Memory, CommonError>> {
  const trimmed = content.trim();

  try {
    return await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: userMemory.id, projectId: userMemory.projectId })
        .from(userMemory)
        .where(and(eq(userMemory.id, id), eq(userMemory.userId, userId)))
        .limit(1);

      if (!target) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Memory not found",
        });
      }

      const scopeKey = target.projectId ?? "global";
      const scopeCondition = target.projectId
        ? eq(userMemory.projectId, target.projectId)
        : isNull(userMemory.projectId);

      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext('user_memory:' || ${userId} || ':' || ${scopeKey}))`,
      );

      const [duplicate] = await tx
        .select({ id: userMemory.id })
        .from(userMemory)
        .where(
          and(
            eq(userMemory.userId, userId),
            scopeCondition,
            ne(userMemory.id, id),
            sql`lower(${userMemory.content}) = lower(${trimmed})`,
          ),
        )
        .limit(1);

      if (duplicate) {
        return fail({
          code: ERROR_CODE.CONFLICT,
          message: "A matching memory already exists",
        });
      }

      const [updated] = await tx
        .update(userMemory)
        .set({
          content: trimmed,
          updatedAt: new Date(),
        })
        .where(and(eq(userMemory.id, id), eq(userMemory.userId, userId)))
        .returning();

      if (!updated) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Memory not found",
        });
      }

      return ok({
        id: updated.id,
        userId: updated.userId,
        projectId: updated.projectId ?? null,
        content: updated.content,
        createdAt: new Date(updated.createdAt),
        updatedAt: new Date(updated.updatedAt),
      });
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown> | null;
    const cause = err?.cause as Record<string, unknown> | undefined;
    if (err?.code === "23505" || cause?.code === "23505") {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "A matching memory already exists",
      });
    }
    throw error;
  }
}
