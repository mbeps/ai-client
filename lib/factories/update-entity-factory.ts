import { z } from "zod";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { UpdateEntityConfig } from "@/types/lib/factories/update-entity-factory";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "factory"]);

/**
 * A factory function to create a standardized update action for any entity.
 * It handles session retrieval, input validation, ownership check, and database update,
 * returning a Result wrapped by defineAction.
 *
 * @param config - Configuration object for the update action.
 * @returns An async function that performs the update and returns a Result.
 * @author Maruf Bepary
 */
export function updateEntityFactory<TSchema, TResult>(
  config: UpdateEntityConfig<TSchema, TResult>,
) {
  const { table, schema, mapValues } = config;

  return defineAction(
    async (
      id: string,
      data: TSchema,
    ): Promise<Result<TResult, CommonError>> => {
      const session = await requireSession();

      // Validate inputs
      const idParsed = z.uuid().safeParse(id);
      if (!idParsed.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "Invalid entity ID format",
        });
      }
      const validatedId = idParsed.data;

      const dataParsed = schema.safeParse(data);
      if (!dataParsed.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: dataParsed.error.issues[0]?.message ?? "Invalid input",
          issues: formatZodErrorIssues(dataParsed.error),
        });
      }
      const validatedData = dataParsed.data;

      // Prepare update data
      const updateValues: Record<string, unknown> = mapValues
        ? mapValues(validatedData)
        : Object.fromEntries(
            Object.entries(validatedData as Record<string, unknown>).filter(
              ([_, v]) => v !== undefined,
            ),
          );

      if (Object.keys(updateValues).length === 0) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "No fields provided to update",
        });
      }

      // Ensure updatedAt is set if the table has it
      if ("updatedAt" in table) {
        updateValues.updatedAt = new Date();
      }

      const [row] = await db
        .update(table)
        .set(updateValues)
        .where(whereOwner(table, validatedId, session.user.id))
        .returning();

      if (!row) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      log.info("Updated entity (id: {id})", {
        id: validatedId,
        userId: session.user.id,
      });

      return ok(row as TResult);
    },
  );
}
