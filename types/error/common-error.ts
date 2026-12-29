import type { AppError } from "@/types/error/app-error";

/** Errors shared by otherwise unrelated operations. */
export type CommonError = Extract<
  AppError,
  {
    code:
      | "UNAUTHORIZED"
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "RATE_LIMIT"
      | "INVALID_INPUT"
      | "CONFLICT"
      | "STORAGE_LIMIT_EXCEEDED"
      | "PROVIDER_KEY_CORRUPTED"
      | "INTERNAL";
  }
>;
