import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { toAppError } from "@/lib/error/to-app-error";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { AppError } from "@/types/error/app-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "factory"]);

/**
 * Configuration for creating a Server Action that inserts a new owned row.
 *
 * @template TSchema - Zod inference type for the input schema.
 */
export interface CreateEntityConfig<
  TSchema,
  TResult = Record<string, unknown>,
> {
  /** Drizzle table object (must have .id and .userId columns). */
  table: PgTable & { id: PgColumn; userId: PgColumn };
  /** Zod schema for validating the input payload. */
  schema: z.ZodType<TSchema>;
  /**
   * Optional transform function that maps validated data to the insert values object.
   * Receives validated data and the authenticated user's ID.
   * Omit to spread `validated` and inject `userId` automatically.
   */
  mapValues?: (validated: TSchema, userId: string) => Record<string, unknown>;
  /**
   * Optional async hook that runs **after** schema validation and **before** database insertion.
   * Receives the validated payload and the authenticated user's ID.
   * Useful for side-effect pre-checks (e.g. verifying a provider is configured).
   */
  beforeValidate?: (data: TSchema, userId: string) => Promise<void>;
  /** Optional label for audit-logging (e.g. "Project"). Suppressed when omitted. */
  auditName?: string;
  /** Optional function that returns extra context for the audit entry. */
  auditData?: (row: TResult) => Record<string, unknown>;
  /** Optional post-insert transform (e.g. redacting sensitive fields before returning). */
  transformResult?: (row: TResult) => TResult;
}

/**
 * Creates a Server Action that inserts a new row into the given table with ownership bound to the authenticated user.
 * Wraps the handler in defineAction and returns a Result.
 *
 * @param config - Target config
 * @returns Server action returning a Result
 * @author Maruf Bepary
 */
export function createEntityFactory<TSchema, TResult>(
  config: CreateEntityConfig<TSchema, TResult>,
) {
  return defineAction(
    async (data: TSchema): Promise<Result<TResult, AppError>> => {
      const session = await requireSession();

      const parsed = config.schema.safeParse(data);
      if (!parsed.success) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: parsed.error.issues[0]?.message ?? "Invalid input",
          issues: formatZodErrorIssues(parsed.error),
        });
      }

      const validated = parsed.data;

      if (config.beforeValidate) {
        try {
          await config.beforeValidate(validated, session.user.id);
        } catch (err) {
          unstable_rethrow(err);
          if (err instanceof AppException) {
            return fail(err.error);
          }
          return fail(toAppError(err));
        }
      }
      const values = config.mapValues
        ? config.mapValues(validated, session.user.id)
        : { ...validated, userId: session.user.id };

      const rows = (await db
        .insert(config.table)
        .values(values)
        .returning()) as TResult[];
      const row = rows[0];

      if (config.auditName) {
        log.info("Created {entity} (id: {id})", {
          entity: config.auditName,
          id: (row as { id?: string } | undefined)?.id,
          userId: session.user.id,
          ...(config.auditData?.(row) ?? {}),
        });
      }

      return ok(config.transformResult ? config.transformResult(row) : row);
    },
  );
}
