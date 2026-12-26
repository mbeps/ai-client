"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { requireSession } from "@/lib/auth/require-session";
import { unbindDeletedModelRefs } from "@/lib/db/unbind-array-refs/unbind-deleted-model-refs";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "model"]);

const deleteModelIdsSchema = z.array(idField).max(1000);

/**
 * Deletes one or more AI models belonging to the authenticated user and
 * transactionally unbinds orphaned model references from agents, workflows,
 * and workflow nodes.
 *
 * @param modelIdOrIds - UUID of a single model or array of UUIDs to delete
 * @returns Result with the number of models successfully deleted
 * @author Maruf Bepary
 */
export const deleteModel = defineAction(
  async (
    modelIdOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const rawIds = Array.isArray(modelIdOrIds) ? modelIdOrIds : [modelIdOrIds];

    if (rawIds.length === 0) {
      return ok({ deletedCount: 0 });
    }

    const parsed = deleteModelIdsSchema.safeParse(rawIds);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format or batch size exceeded",
      });
    }

    const deleted = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(aiModel)
        .where(
          and(
            inArray(aiModel.id, parsed.data),
            eq(aiModel.userId, session.user.id),
          ),
        )
        .returning({ id: aiModel.id, modelId: aiModel.modelId });

      if (rows.length === 0) {
        return [];
      }

      await unbindDeletedModelRefs(tx, session.user.id, rows);
      return rows;
    });

    if (deleted.length === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info("Models deleted successfully (count: {count})", {
      count: deleted.length,
      ids: deleted.map((r) => r.id),
      userId: session.user.id,
    });

    return ok({ deletedCount: deleted.length });
  },
);
