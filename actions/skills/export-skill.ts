"use server";

import { z } from "zod";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { createSkillZip } from "@/lib/skills/create-skill-zip";
import { getSkillForUser } from "@/lib/skills/skill-crud-service";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Generates and returns a base64-encoded ZIP archive of an Agent Skill and its bundled subfiles (owner-only).
 *
 * @param skillId - UUID of the skill to export
 * @returns Result wrapping object containing suggested ZIP filename and base64-encoded archive buffer
 * @author Maruf Bepary
 */
export const exportSkillZip = defineAction(
  async (
    skillId: string,
  ): Promise<Result<{ filename: string; base64: string }, CommonError>> => {
    const session = await requireSession();
    const validatedId = z.uuid().safeParse(skillId);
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
    if (accessRes.value.role !== "owner") {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "Forbidden",
      });
    }

    const skill = await getSkillForUser(
      accessRes.value.ownerId,
      validatedId.data,
    );
    if (!skill) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const zipBuf = createSkillZip({
      name: skill.name,
      displayName: skill.displayName,
      description: skill.description,
      content: skill.content,
      files: skill.files ?? [],
    });

    return ok({
      filename: `${skill.name}.zip`,
      base64: zipBuf.toString("base64"),
    });
  },
);
