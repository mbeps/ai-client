import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "factory"]);

/**
 * Configuration for creating a Server Action that renames an owned row.
 */
export interface RenameEntityConfig {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /** Column name for the display-name field — defaults to `"name"`. */
  nameField?: string;
  /**
   * When `true` (default), the `id` parameter is validated as a UUID before
   * being used in the query. Set to `false` if your table uses a non-UUID
   * primary key.
   */
  validateId?: boolean;
  /** Optional schema for validating the `name` value. Falls back to a plain string when omitted. */
  nameSchema?: z.ZodType<string>;
}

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
        const issues = nameParsed.error.issues.map((i) =>
          i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message,
        );
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: nameParsed.error.issues[0]?.message ?? "Invalid name",
          issues,
        });
      }
      const resolvedName = nameParsed.data;

      const updateValues: Record<string, unknown> = {
        [nameField]: resolvedName,
        ...("updatedAt" in config.table ? { updatedAt: new Date() } : {}),
      };

      const [updated] = await db
        .update(config.table)
        .set(updateValues)
        .where(whereOwner(config.table, resolvedId, session.user.id))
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
