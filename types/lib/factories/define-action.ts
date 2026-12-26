import type { ERROR_CODE } from "@/lib/error/error-code";
import type { AppError } from "@/types/error/app-error";
import type { Result } from "@/types/result";

/** Configuration options controlling server action execution guards. */
export interface DefineActionOptions {
  /** Allow this action to execute even when the current user's storage is at or above limit. */
  allowWhenStorageFull?: boolean;
}

/** Async server action handler returning a typed `Result`. */
export type ActionHandler<
  TArgs extends readonly unknown[],
  TResult,
  TError extends AppError,
> = (...args: TArgs) => Promise<Result<TResult, TError>>;

/** Union of domain errors and standard framework errors returned by `defineAction`. */
export type ActionError<TError extends AppError> =
  | TError
  | { readonly code: typeof ERROR_CODE.UNAUTHORIZED; readonly message: string }
  | {
      readonly code: typeof ERROR_CODE.INVALID_INPUT;
      readonly message: string;
      readonly issues: string[];
    }
  | { readonly code: typeof ERROR_CODE.CONFLICT; readonly message: string }
  | {
      readonly code: typeof ERROR_CODE.STORAGE_LIMIT_EXCEEDED;
      readonly message: string;
    }
  | {
      readonly code: typeof ERROR_CODE.INTERNAL;
      readonly message: string;
      readonly ref: string;
    };
