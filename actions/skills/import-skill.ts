"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { skill } from "@/drizzle/schemas/skill-schema";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { extractSkillFromZip } from "@/lib/skills/extract-skill-from-zip";
import { parseSkillMarkdown } from "@/lib/skills/parse-skill-markdown";
import { sanitizeSkillSlug } from "@/lib/skills/sanitize-skill-slug";
import {
  bundledFilesSchema,
  SKILL_DESCRIPTION_MAX_LENGTH,
} from "@/schemas/skill/skill";
import {
  assertSkillBodyWithinBudget,
  assertSkillBundleWithinBudget,
  SkillBundleBudgetError,
  skillBundledFilePathSchema,
} from "@/schemas/skill/skill-file";
import type { ImportSkillError } from "@/types/actions/skills/import-skill";
import type { ParsedSkill } from "@/types/lib/skills/parse-skill-markdown";
import type { Result } from "@/types/result";
import type { SkillRow } from "@/types/skill/skill-row";

const MAX_SKILL_IMPORT_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Imports an Agent Skill from an uploaded .md or .zip file.
 * Handles YAML frontmatter extraction, bundle packaging, and slug generation.
 *
 * @param formData - Form data containing the uploaded "file" field (.md or .zip)
 * @returns Result wrapping imported skill database record
 * @author Maruf Bepary
 */
export const importSkillFile = defineAction(
  async (formData: FormData): Promise<Result<SkillRow, ImportSkillError>> => {
    const session = await requireSession();
    const rawFile = formData.get("file");

    if (!(rawFile instanceof File)) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "No file uploaded",
      });
    }
    const file = rawFile;

    if (file.size > MAX_SKILL_IMPORT_FILE_BYTES) {
      return fail({
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: "Skill import file must be 2 MB or smaller",
      });
    }

    const fileName = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());

    if (buffer.byteLength > MAX_SKILL_IMPORT_FILE_BYTES) {
      return fail({
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: "Skill import file must be 2 MB or smaller",
      });
    }

    let parsedSkill: ParsedSkill;

    try {
      if (fileName.endsWith(".zip")) {
        parsedSkill = extractSkillFromZip(
          buffer,
          file.name.replace(/\.zip$/i, ""),
        );
      } else if (fileName.endsWith(".md") || fileName.endsWith(".txt")) {
        const textContent = buffer.toString("utf8");
        parsedSkill = parseSkillMarkdown(
          textContent,
          file.name.replace(/\.(md|txt)$/i, ""),
        );
      } else {
        return fail({
          code: ERROR_CODE.UNSUPPORTED_FILE_TYPE,
          message: "Unsupported file format. Please upload a .md or .zip file.",
        });
      }

      if (!parsedSkill.content.trim()) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "Skill instructions (SKILL.md) cannot be empty.",
        });
      }

      parsedSkill.files = bundledFilesSchema.parse(
        parsedSkill.files.map((f) => ({
          ...f,
          path: skillBundledFilePathSchema.parse(f.path),
        })),
      );

      const hasNulByte =
        parsedSkill.name.includes("\u0000") ||
        parsedSkill.displayName.includes("\u0000") ||
        parsedSkill.description.includes("\u0000") ||
        parsedSkill.content.includes("\u0000") ||
        parsedSkill.files.some((f) => f.content.includes("\u0000"));
      if (hasNulByte) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "Imported skill contains invalid NUL bytes.",
        });
      }

      assertSkillBodyWithinBudget(parsedSkill.content);
      assertSkillBundleWithinBudget(parsedSkill.files);
    } catch (err) {
      if (
        err instanceof AppException &&
        (err.error.code === ERROR_CODE.INVALID_INPUT ||
          err.error.code === ERROR_CODE.FILE_TOO_LARGE ||
          err.error.code === ERROR_CODE.UNSUPPORTED_FILE_TYPE)
      ) {
        return fail(err.error);
      }
      if (err instanceof SkillBundleBudgetError) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: err.message,
        });
      }
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: err instanceof Error ? err.message : "Failed to parse file",
      });
    }

    let finalSlug = sanitizeSkillSlug(parsedSkill.name) || "imported-skill";

    // Check if slug is taken; if so, append suffix
    const existing = await db
      .select({ id: skill.id })
      .from(skill)
      .where(and(eq(skill.userId, session.user.id), eq(skill.name, finalSlug)))
      .limit(1);

    if (existing.length > 0) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      finalSlug = `${finalSlug.slice(0, 58)}-${randomSuffix}`;
    }

    const [row] = await db
      .insert(skill)
      .values({
        userId: session.user.id,
        name: finalSlug,
        displayName: parsedSkill.displayName.slice(0, 100),
        description: parsedSkill.description.slice(
          0,
          SKILL_DESCRIPTION_MAX_LENGTH,
        ),
        content: parsedSkill.content,
        files: parsedSkill.files,
        enabled: true,
      })
      .returning();

    return ok(row as SkillRow);
  },
);
