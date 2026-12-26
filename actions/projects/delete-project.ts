"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { requireSession } from "@/lib/auth/require-session";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/array-overlaps-sql";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/remove-ids-from-array-sql";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "projects"]);
const deleteIdsSchema = z.array(z.uuid()).max(100);

/**
 * Deletes one or more projects and atomically unbinds them from skills and
 * prompts for the authenticated user within a single transaction. Chats are
 * unbound by the `chat.project_id` `ON DELETE SET NULL` foreign key.
 *
 * @param idOrIds - UUID or array of UUIDs of the projects to delete; must be owned by the authenticated user.
 * @returns Result wrapping the number of projects successfully deleted.
 */
export const deleteProject = defineAction(
  async (
    idOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const rawIds = Array.isArray(idOrIds) ? idOrIds : [idOrIds];

    if (rawIds.length === 0) {
      return ok({ deletedCount: 0 });
    }

    const parsed = deleteIdsSchema.safeParse(rawIds);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format or batch size exceeded",
      });
    }

    const deleted = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(project)
        .where(whereOwner(project, parsed.data, session.user.id))
        .returning({ id: project.id });

      if (rows.length === 0) {
        return [];
      }

      const deletedIds = rows.map((r) => r.id);
      await Promise.all([
        tx
          .update(skill)
          .set({
            projectIds: removeIdsFromArraySql(skill.projectIds, deletedIds),
          })
          .where(
            and(
              eq(skill.userId, session.user.id),
              arrayOverlapsSql(skill.projectIds, deletedIds),
            ),
          ),
        tx
          .update(prompt)
          .set({
            projectIds: removeIdsFromArraySql(prompt.projectIds, deletedIds),
          })
          .where(
            and(
              eq(prompt.userId, session.user.id),
              arrayOverlapsSql(prompt.projectIds, deletedIds),
            ),
          ),
      ]);

      return rows;
    });

    if (deleted.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info("Deleted projects (count: {deletedCount})", {
      deletedCount: deleted.length,
      userId: session.user.id,
    });

    return ok({ deletedCount: deleted.length });
  },
  { allowWhenStorageFull: true },
);
