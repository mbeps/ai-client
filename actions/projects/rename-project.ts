"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { project } from "@/drizzle/schemas/project-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { renameProjectSchema } from "@/schemas/project/project";
import type { CommonError } from "@/types/error/common-error";
import type { ProjectRow } from "@/types/project/project-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "projects"]);

/**
 * Renames a project after verifying update access.
 *
 * @param id - UUID of the project to rename.
 * @param name - New display name validated against `renameProjectSchema`.
 * @returns Result wrapping the updated project record.
 */
export const renameProject = defineAction(
  async (
    id: string,
    name: string,
  ): Promise<Result<ProjectRow, CommonError>> => {
    const session = await requireSession();

    const idParsed = z.uuid().safeParse(id);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid entity ID format",
      });
    }

    const validatedName = renameProjectSchema.shape.name.parse(name);

    const access = await requireAccess(
      session.user.id,
      "project",
      idParsed.data,
      "update",
    );
    if (!access.ok) return access;

    const [updated] = await db
      .update(project)
      .set({ name: validatedName, updatedAt: new Date() })
      .where(eq(project.id, idParsed.data))
      .returning();

    if (!updated) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info("Renamed entity (id: {id})", {
      id: idParsed.data,
      userId: session.user.id,
    });

    return ok(updated as ProjectRow);
  },
);
