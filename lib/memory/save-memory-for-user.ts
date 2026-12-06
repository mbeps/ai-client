import { and, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";
import type { CommonError } from "@/types/error/common-error";
import type { Memory } from "@/types/memory/memory";
import type { Result } from "@/types/result";

const MAX_USER_MEMORIES = 500;

/**
 * Saves a new user memory in PostgreSQL or updates the timestamp if an identical
 * memory already exists for the user (case-insensitive deduplication),
 * serialized per user via advisory lock inside a transaction with a 500-row cap.
 *
 * @param userId - ID of the owning user
 * @param content - Text memory content
 * @returns Result wrapping the persisted Memory object
 * @author Maruf Bepary
 */
export async function saveMemoryForUser(
  userId: string,
  content: string,
): Promise<Result<Memory, CommonError>> {
  let memoryEnabled = true;
  try {
    const settings = await getUserSettingsByUserId(userId);
    if (settings && settings.memoryEnabled === false) {
      memoryEnabled = false;
    }
  } catch {
    memoryEnabled = false;
  }
  if (!memoryEnabled) {
    return fail({
      code: ERROR_CODE.FORBIDDEN,
      message: "Memory is disabled for this user",
    });
  }

  const trimmed = content.trim();

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('user_memory:' || ${userId}))`,
    );

    const [existing] = await tx
      .select()
      .from(userMemory)
      .where(
        and(
          eq(userMemory.userId, userId),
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
        content: existing.content,
        createdAt: new Date(existing.createdAt),
        updatedAt: new Date(updated?.updatedAt ?? existing.updatedAt),
        deduplicated: true,
      });
    }

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(userMemory)
      .where(eq(userMemory.userId, userId));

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
        content: conflicting.content,
        createdAt: new Date(conflicting.createdAt),
        updatedAt: new Date(conflicting.updatedAt),
        deduplicated: true,
      });
    }

    return ok({
      id: inserted.id,
      userId: inserted.userId,
      content: inserted.content,
      createdAt: new Date(inserted.createdAt),
      updatedAt: new Date(inserted.updatedAt),
      deduplicated: false,
    });
  });
}
