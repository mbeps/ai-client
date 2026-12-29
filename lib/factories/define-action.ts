import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { fail } from "@/lib/result/fail";
import { isCurrentUserStorageFull } from "@/lib/storage/current-user-storage";
import { STORAGE_LIMIT_MESSAGE } from "@/lib/storage/storage-quota";
import type { AppError } from "@/types/error/app-error";
import type {
  ActionError,
  ActionHandler,
  DefineActionOptions,
} from "@/types/lib/factories/define-action";
import type { Result } from "@/types/result";

/**
 * Checks whether an error or its cause is a PostgreSQL unique-constraint violation (`23505`).
 *
 * @param error - Unknown thrown error
 * @returns `true` if PostgreSQL error code `23505` is present
 */
function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

/**
 * Higher-order function wrapping Server Actions to ensure all expected and unexpected errors
 * cross the boundary as typed Result values instead of masked digests.
 *
 * Defaults to denying mutations/reads when the current user's storage is full unless
 * `options.allowWhenStorageFull` is `true` (used by cleanup, delete, and storage-management actions;
 * profile routes use Better Auth directly).
 *
 * @param handler - The asynchronous action function returning a Result
 * @param options - Optional execution flags
 * @returns Wrapped action function guaranteed to return a Result
 * @author Maruf Bepary
 */
export function defineAction<
  TArgs extends readonly unknown[],
  TResult extends Result<unknown, AppError>,
>(
  handler: ActionHandler<TArgs, TResult>,
  options?: DefineActionOptions,
): (...args: TArgs) => Promise<TResult | Result<never, ActionError<never>>> {
  return async (
    ...args: TArgs
  ): Promise<TResult | Result<never, ActionError<never>>> => {
    try {
      if (
        !options?.allowWhenStorageFull &&
        (await isCurrentUserStorageFull())
      ) {
        return fail({
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
          message: STORAGE_LIMIT_MESSAGE,
        });
      }
      return await handler(...args);
    } catch (error: unknown) {
      unstable_rethrow(error);

      if (
        error instanceof AppException &&
        error.error.code === ERROR_CODE.UNAUTHORIZED
      ) {
        return fail({
          code: ERROR_CODE.UNAUTHORIZED,
          message: "Unauthorized",
        });
      }

      if (error instanceof ZodError) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: error.issues[0]?.message ?? "Invalid input",
          issues: formatZodErrorIssues(error),
        });
      }

      if (isPgUniqueViolation(error)) {
        return fail({
          code: ERROR_CODE.CONFLICT,
          message: "Resource already exists",
        });
      }

      return fail(maskInternalError("execute server action"));
    }
  };
}
