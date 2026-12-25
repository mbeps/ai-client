"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { getSkillForUser } from "@/lib/skills/skill-crud-service";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { SharedAccess } from "@/types/sharing/shared-access";
import type { SkillRow } from "@/types/skill/skill-row";

/**
 * Fetches a single Agent Skill by ID if owned by or shared with the authenticated user.
 *
 * @param id - UUID of the skill to fetch
 * @returns Result wrapping skill database record (with `access` for non-owners)
 * @author Maruf Bepary
 */
export const getSkill = defineAction(
  async (id: string): Promise<Result<SkillRow, CommonError>> => {
    const session = await requireSession();
    const validatedId = z.uuid().safeParse(id);
    if (!validatedId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid skill ID",
      });
    }

    const accessRes = await requireAccess(
      session.user.id,
      "skill",
      validatedId.data,
      "read",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const isOwner = accessRes.value.role === "owner";
    const row = await getSkillForUser(
      accessRes.value.ownerId,
      validatedId.data,
    );
    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    if (isOwner) {
      return ok(row);
    }

    const ownerRows = await db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, accessRes.value.ownerId));
    const access: SharedAccess = {
      role: accessRes.value.role,
      ownerId: accessRes.value.ownerId,
      ownerName: ownerRows[0]?.name ?? "Unknown",
    };

    return ok({ ...row, access });
  },
);
