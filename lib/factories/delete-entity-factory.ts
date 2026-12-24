import { z } from "zod";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { deleteResourceWithUnbind } from "@/lib/db/delete-resource-with-unbind";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { DeleteEntityConfig } from "@/types/lib/factories/delete-entity-factory";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "factory"]);

const deleteIdsSchema = z.array(z.uuid()).max(100);

async function executeDelete(
  config: DeleteEntityConfig,
  ids: string[],
  userId: string,
): Promise<Array<{ id: string }>> {
  if (config.unbind) {
    const unbindOptions = {
      table: config.unbind.table,
      field: config.unbind.field,
    };
    return config.onDeleteTx
      ? await deleteResourceWithUnbind(
          config.table,
          ids,
          userId,
          unbindOptions,
          (tx, ownedIds) => config.onDeleteTx!(tx, userId, ownedIds),
        )
      : await deleteResourceWithUnbind(
          config.table,
          ids,
          userId,
          unbindOptions,
        );
  }

  if (config.onDeleteTx) {
    return await db.transaction(async (tx) => {
      const deleted = (await tx
        .delete(config.table)
        .where(whereOwner(config.table, ids, userId))
        .returning({ id: config.table.id })) as Array<{ id: string }>;

      if (deleted.length === 0) {
        return [];
      }

      await config.onDeleteTx!(
        tx,
        userId,
        deleted.map((r) => r.id),
      );
      return deleted;
    });
  }

  return (await db
    .delete(config.table)
    .where(whereOwner(config.table, ids, userId))
    .returning({ id: config.table.id })) as Array<{ id: string }>;
}

/**
 * Creates a Server Action that deletes an owned row after verifying ownership.
 * Wraps the action in defineAction and returns a Result.
 *
 * @param config - Target config
 * @returns The resolved Result
 * @author Maruf Bepary
 */
export function deleteEntityFactory(config: DeleteEntityConfig) {
  return defineAction(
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

      const results = await executeDelete(config, parsed.data, session.user.id);
      const deletedCount = results.length;
      if (deletedCount === 0) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      if (config.onDelete) {
        await config.onDelete(
          session.user.id,
          results.map((r) => r.id),
        );
      }

      log.info("Deleted entities (count: {deletedCount})", {
        deletedCount,
        userId: session.user.id,
      });

      return ok({ deletedCount });
    },
    { allowWhenStorageFull: true },
  );
}
