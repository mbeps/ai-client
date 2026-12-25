"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { skill } from "@/drizzle/schemas/skill-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { SkillRow } from "@/types/skill/skill-row";

/**
 * Toggles the enabled status of an Agent Skill (owner-only).
 * Recipients cannot toggle `enabled` on a shared skill; they can leave the share instead.
 *
 * @param id - UUID of the skill to toggle
 * @param enabled - Target boolean enabled state
 * @returns Result wrapping updated skill database record
 * @author Maruf Bepary
 */
export const toggleSkillEnabled = defineAction(
  async (
    id: string,
    enabled: boolean,
  ): Promise<Result<SkillRow, CommonError>> => {
    const session = await requireSession();
    const validatedId = z.uuid().safeParse(id);
    if (!validatedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid skill ID",
      });
    }
    const validatedEnabled = z.boolean().safeParse(enabled);
    if (!validatedEnabled.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid enabled flag",
      });
    }

    const accessRes = await requireAccess(
      session.user.id,
      "skill",
      validatedId.data,
      "delete",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const [row] = await db
      .update(skill)
      .set({
        enabled: validatedEnabled.data,
        updatedAt: new Date(),
      })
      .where(
        and(eq(skill.id, validatedId.data), eq(skill.userId, session.user.id)),
      )
      .returning();

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(row as SkillRow);
  },
);
