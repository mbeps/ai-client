import { ZodError } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { isContentFilter } from "@/lib/error/is-content-filter";
import { isContextWindowExceeded } from "@/lib/error/is-context-window-exceeded";
import { isInvalidApiKey } from "@/lib/error/is-invalid-api-key";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { normalizeRateLimitMessage } from "@/lib/error/normalize-rate-limit-message";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import type { AppError } from "@/types/error/app-error";

/**
 * Classifies an HTTP API call error (e.g. AI SDK `APICallError`) into a typed `AppError`.
 */
function classifyHttpApiError(error: {
  statusCode: number;
  url?: string;
}): AppError {
  if (isContextWindowExceeded(error)) {
    return {
      code: ERROR_CODE.CONTEXT_WINDOW_EXCEEDED,
      message:
        "This conversation is too long for the selected model. Start a new chat or use a model with a larger context window.",
    };
  }
  if (isContentFilter(error)) {
    return {
      code: ERROR_CODE.CONTENT_FILTER,
      message:
        "The AI provider blocked this content. Try rephrasing your message.",
    };
  }
  if (
    error.statusCode === 429 ||
    error.statusCode === 402 ||
    isRateLimitError(error)
  ) {
    return {
      code: ERROR_CODE.RATE_LIMIT,
      message:
        error.statusCode === 402
          ? "Provider quota or billing limit exceeded (HTTP 402)."
          : normalizeRateLimitMessage(error),
    };
  }
  if (
    error.statusCode === 401 ||
    error.statusCode === 403 ||
    isInvalidApiKey(error)
  ) {
    return {
      code: ERROR_CODE.INVALID_API_KEY,
      message:
        "Authentication failed with the AI provider. Check your API key.",
    };
  }
  return {
    code: ERROR_CODE.UPSTREAM_HTTP,
    message: `Upstream AI provider returned HTTP ${error.statusCode}.`,
    status: error.statusCode,
  };
}

/**
 * Classifies a standard `Error` instance (non-Zod, non-HTTP-API) into an `AppError`,
 * or returns `null` to fall through to masked `INTERNAL` error handling.
 */
function classifyStandardError(error: Error): AppError | null {
  if (error.message === "Not Found") {
    return { code: ERROR_CODE.NOT_FOUND, message: "Not Found" };
  }
  if (error.message === "Unauthorized") {
    return { code: ERROR_CODE.UNAUTHORIZED, message: "Unauthorized" };
  }
  if (error instanceof RateLimitError) {
    return {
      code: ERROR_CODE.RATE_LIMIT,
      message: error.message,
      ...(error.retryAfter !== undefined
        ? { retryAfterSeconds: error.retryAfter }
        : {}),
    };
  }

  if (
    error instanceof ProviderNotConfiguredError ||
    error instanceof ProviderKeyCorruptedError ||
    error instanceof RagExtractionEmptyError ||
    error instanceof ToolsNotSupportedError ||
    error instanceof VisionNotSupportedError
  ) {
    return { code: error.code, message: error.message };
  }

  if (isContextWindowExceeded(error)) {
    return {
      code: ERROR_CODE.CONTEXT_WINDOW_EXCEEDED,
      message:
        "This conversation is too long for the selected model. Start a new chat or use a model with a larger context window.",
    };
  }
  if (isContentFilter(error)) {
    return {
      code: ERROR_CODE.CONTENT_FILTER,
      message:
        "The AI provider blocked this content. Try rephrasing your message.",
    };
  }
  if (isInvalidApiKey(error)) {
    return {
      code: ERROR_CODE.INVALID_API_KEY,
      message:
        "The API key for this provider is missing or invalid. Check your settings.",
    };
  }
  if (error.name === "TimeoutError") {
    return {
      code: ERROR_CODE.UPSTREAM_HTTP,
      message: "Request timed out.",
    };
  }
  if (isRateLimitError(error)) {
    return {
      code: ERROR_CODE.RATE_LIMIT,
      message: normalizeRateLimitMessage(error),
    };
  }

  return null;
}

/**
 * Maps any caught exception, error value, or rejection into a canonical typed AppError.
 * Ensures consistent serialization across Server Actions, API routes, and background jobs.
 *
 * @param error - The raw caught error, exception, or primitive
 * @returns Standardized AppError with error code and user-facing message
 * @author Maruf Bepary
 */
export function toAppError(error: unknown): AppError {
  // Provider retry wrappers are untrusted and can contain cyclic chains.
  for (let depth = 0; depth < 5; depth++) {
    if (
      !error ||
      typeof error !== "object" ||
      !("name" in error) ||
      error.name !== "AI_RetryError" ||
      !("lastError" in error) ||
      error.lastError === undefined
    ) {
      break;
    }
    error = error.lastError;
  }

  if (error instanceof AppException) {
    const { code, message } = error.error;
    switch (code) {
      case ERROR_CODE.INVALID_INPUT:
        return { code, message, issues: error.error.issues };
      case ERROR_CODE.RATE_LIMIT:
        return {
          code,
          message,
          retryAfterSeconds: error.error.retryAfterSeconds,
        };
      case ERROR_CODE.INTERNAL: {
        const { ref } = error.error;
        return { code, message: `Something went wrong. (Ref: ${ref})`, ref };
      }
      case ERROR_CODE.MODEL_MALFORMED_ID:
        return { code, message, invalidCount: error.error.invalidCount };
      case ERROR_CODE.UPSTREAM_HTTP:
        return { code, message, status: error.error.status };
      default:
        return { code, message };
    }
  }

  if (error instanceof ZodError) {
    return {
      code: ERROR_CODE.INVALID_INPUT,
      message: error.issues[0]?.message ?? "Invalid input",
      issues: formatZodErrorIssues(error),
    };
  }

  // Postgres unique constraint violation (code 23505) directly or wrapped in cause
  const errObj = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const pgCode = errObj?.code ?? errObj?.cause?.code;
  if (pgCode === "23505") {
    return {
      code: ERROR_CODE.CONFLICT,
      message: "A resource with this identifier already exists.",
    };
  }

  if (
    error &&
    typeof error === "object" &&
    typeof (error as { statusCode?: unknown }).statusCode === "number"
  ) {
    return classifyHttpApiError(error as { statusCode: number; url?: string });
  }

  if (error instanceof Error) {
    const classified = classifyStandardError(error);
    if (classified) {
      return classified;
    }
  }

  return maskInternalError("normalize application error");
}
