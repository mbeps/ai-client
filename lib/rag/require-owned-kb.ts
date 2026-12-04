import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";
import type { Result } from "@/types/result";

/**
 * Fetches a knowledge base owned by `userId`, or returns a `NOT_FOUND` Result.
 *
 * @param kbId - Knowledge base ID to verify
 * @param userId - Authenticated user ID
 * @returns `ok(kb)` when owned, or `fail(NOT_FOUND)` otherwise
 */
export async function requireOwnedKb(
  kbId: string,
  userId: string,
): Promise<Result<KnowledgebaseRow, CommonError>> {
  const [kb] = await db
    .select()
    .from(knowledgebase)
    .where(and(eq(knowledgebase.id, kbId), eq(knowledgebase.userId, userId)));

  if (!kb) {
    return fail({
      code: ERROR_CODE.NOT_FOUND,
      message: "Not Found",
    });
  }

  return ok(kb);
}
