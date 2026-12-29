import type { AppError } from "@/types/error/app-error";

/**
 * Exception class used exclusively for unwinding internal boundaries (e.g. database transactions)
 * before conversion to a Result object. Never leaked across Server Actions or Inngest boundaries.
 *
 * @author Maruf Bepary
 */
export class AppException extends Error {
  readonly error: AppError;

  get code(): AppError["code"] {
    return this.error.code;
  }

  constructor(error: AppError) {
    super(error.message);
    this.name = "AppException";
    this.error = error;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
