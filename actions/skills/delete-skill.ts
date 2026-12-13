"use server";

import { z } from "zod";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { deleteSkillsForUser } from "@/lib/skills/skill-crud-service";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const deleteSkillIdsSchema = z.array(z.uuid()).max(100);

/**
 * Deletes one or more Agent Skills, verifying ownership by the authenticated user.
 *
 * @param idOrIds - Single UUID or array of skill UUIDs to delete
 * @returns Result wrapping object with the number of skills deleted
 * @author Maruf Bepary
 */
export const deleteSkill = defineAction(
  async (
    idOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const rawIds = Array.isArray(idOrIds) ? idOrIds : [idOrIds];

    if (rawIds.length === 0) {
      return ok({ deletedCount: 0 });
    }

    const validatedIds = deleteSkillIdsSchema.safeParse(rawIds);
    if (!validatedIds.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid skill ID",
      });
    }

    const { deletedCount } = await deleteSkillsForUser(
      session.user.id,
      validatedIds.data,
    );

    if (deletedCount === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok({ deletedCount });
  },
);
