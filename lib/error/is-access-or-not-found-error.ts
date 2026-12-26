import { ACCESS_OR_NOT_FOUND_PATTERNS } from "@/hooks/chat/stream/use-stream-types";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Checks whether an error is a 404 or authorization/access failure.
 * Supports Error instances, AppError objects, and Result failure shapes.
 */
export function isAccessOrNotFoundError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "object") {
    if ("code" in err) {
      const code = (err as { code: unknown }).code;
      if (
        code === ERROR_CODE.NOT_FOUND ||
        code === ERROR_CODE.UNAUTHORIZED ||
        code === ERROR_CODE.FORBIDDEN
      ) {
        return true;
      }
    }
    if (
      "error" in err &&
      err.error &&
      typeof err.error === "object" &&
      "code" in err.error
    ) {
      const code = (err.error as { code: unknown }).code;
      if (
        code === ERROR_CODE.NOT_FOUND ||
        code === ERROR_CODE.UNAUTHORIZED ||
        code === ERROR_CODE.FORBIDDEN
      ) {
        return true;
      }
    }
  }
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : typeof err === "object" && "message" in err
          ? String((err as { message: unknown }).message)
          : "";
  return ACCESS_OR_NOT_FOUND_PATTERNS.some((pattern) =>
    message.includes(pattern),
  );
}
