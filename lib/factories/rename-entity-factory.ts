import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { RenameEntityConfig } from "@/types/lib/factories/rename-entity-factory";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "factory"]);

/**
 * Creates a Server Action that renames an owned row after verifying ownership.
 * Wraps the action in defineAction and returns a Result.
 *
 * @param config - Target config
 * @returns The resolved Result
 * @author Maruf Bepary
 */
export function renameEntityFactory<TResult>(config: RenameEntityConfig) {
  const nameField = config.nameField ?? "name";
  const validateId = config.validateId !== false; // default true
  const effectiveNameSchema =
    config.nameSchema ??
    z.string().trim().min(1, "Name cannot be empty").max(100);

  return defineAction(
    async (id: string, name: string): Promise<Result<TResult, CommonError>> => {
      const session = await requireSession();

      let resolvedId = id;
      if (validateId) {
        const idParsed = z.uuid().safeParse(id);
        if (!idParsed.success) {
          return fail({
            code: ERROR_CODE.INVALID_INPUT,
            message: "Invalid entity ID format",
          });
        }
        resolvedId = idParsed.data;
      }

      const nameParsed = effectiveNameSchema.safeParse(name);
      if (!nameParsed.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: nameParsed.error.issues[0]?.message ?? "Invalid name",
          issues: formatZodErrorIssues(nameParsed.error),
        });
      }
      const resolvedName = nameParsed.data;

      const updateValues: Record<string, unknown> = {
        [nameField]: resolvedName,
        ...("updatedAt" in config.table ? { updatedAt: new Date() } : {}),
      };

      if (config.kind) {
        const access = await requireAccess(
          session.user.id,
          config.kind,
          resolvedId,
          "update",
        );
        if (!access.ok) return access;
      }

      const [updated] = await db
        .update(config.table)
        .set(updateValues)
        .where(
          config.kind
            ? eq(config.table.id, resolvedId)
            : whereOwner(config.table, resolvedId, session.user.id),
        )
        .returning();

      if (!updated) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      log.info("Renamed entity (id: {id})", {
        id: resolvedId,
        userId: session.user.id,
      });

      return ok(updated as TResult);
    },
  );
}
