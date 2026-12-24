"use server";

import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { deleteMemoriesForUser } from "@/lib/memory/delete-memories-for-user";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteMemoriesSchema } from "@/schemas/memory/memory";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { DeleteMemoriesInput } from "@/types/schemas/memory/memory";

/**
 * Deletes one or multiple memory items owned by the authenticated user.
 *
 * @param input - DeleteMemoriesInput containing array of memory IDs
 * @returns Result wrapping void
 * @author Maruf Bepary
 */
export const deleteMemories = defineAction(
  async (input: DeleteMemoriesInput): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    const parsed = deleteMemoriesSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }

    await deleteMemoriesForUser(session.user.id, parsed.data.ids);

    return ok(undefined);
  },
);
