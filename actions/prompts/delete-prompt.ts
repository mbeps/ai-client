"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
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

const log = getLogger(["app", "actions", "prompts"]);
const deleteIdsSchema = z.array(z.uuid()).max(100);

/**
 * Deletes one or more slash-command shortcuts (prompts) by ID, verifying ownership
 * by the authenticated user and atomically unbinding agent and project `promptIds`.
 *
 * @param idOrIds - UUID or array of UUIDs of the prompts to delete; must be owned by the authenticated user.
 * @returns Result wrapping the number of prompts successfully deleted.
 */
export const deletePrompt = defineAction(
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
        .delete(prompt)
        .where(whereOwner(prompt, parsed.data, session.user.id))
        .returning({ id: prompt.id });

      if (rows.length === 0) {
        return [];
      }

      const deletedIds = rows.map((r) => r.id);
      await Promise.all([
        tx
          .update(agent)
          .set({
            promptIds: removeIdsFromArraySql(agent.promptIds, deletedIds),
          })
          .where(
            and(
              eq(agent.userId, session.user.id),
              arrayOverlapsSql(agent.promptIds, deletedIds),
            ),
          ),
        tx
          .update(project)
          .set({
            promptIds: removeIdsFromArraySql(project.promptIds, deletedIds),
          })
          .where(
            and(
              eq(project.userId, session.user.id),
              arrayOverlapsSql(project.promptIds, deletedIds),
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

    log.info("Deleted prompts (count: {deletedCount})", {
      deletedCount: deleted.length,
      userId: session.user.id,
    });

    return ok({ deletedCount: deleted.length });
  },
  { allowWhenStorageFull: true },
);
