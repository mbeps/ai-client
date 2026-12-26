import { ZodError } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { isContentFilter } from "@/lib/error/is-content-filter";
import { isContextWindowExceeded } from "@/lib/error/is-context-window-exceeded";
import { isInvalidApiKey } from "@/lib/error/is-invalid-api-key";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { normalizeRateLimitMessage } from "@/lib/error/normalize-rate-limit-message";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { getLogger } from "@/lib/logger";
import type { AppError } from "@/types/error/app-error";

const log = getLogger(["app", "error"]);

const KNOWN_ERROR_CODES = new Set<string>(Object.values(ERROR_CODE));

/**
 * Strips query parameters and fragments from a URL string before logging or displaying it.
 *
 * @param rawUrl - Raw URL string
 * @returns Origin and pathname without query string, or `undefined` when omitted
 */
function stripUrlQuery(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split("?")[0];
  }
}

/**
 * Generates an opaque random reference string for correlating masked internal errors.
 *
 * @returns 8-character hexadecimal reference code
 */
function generateErrorRef(): string {
  return crypto.randomUUID().slice(0, 8);
}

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
    statusCode: error.statusCode,
    url: stripUrlQuery(error.url),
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

  const errCode = (error as { code?: unknown }).code;
  if (
    typeof errCode === "string" &&
    errCode !== ERROR_CODE.INTERNAL &&
    KNOWN_ERROR_CODES.has(errCode)
  ) {
    return {
      code: errCode as AppError["code"],
      message: error.message,
    } as AppError;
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
  if (error.name === "AbortError") {
    return {
      code: ERROR_CODE.INTERNAL,
      message: "Operation was aborted.",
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
  if (error instanceof AppException) {
    return error.error;
  }

  if (
    error &&
    typeof error === "object" &&
    (error as { name?: unknown }).name === "AI_RetryError" &&
    "lastError" in error &&
    (error as { lastError?: unknown }).lastError !== undefined &&
    (error as { lastError?: unknown }).lastError !== error
  ) {
    return toAppError((error as { lastError: unknown }).lastError);
  }

  if (
    error &&
    typeof error === "object" &&
    !(error instanceof Error) &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    KNOWN_ERROR_CODES.has((error as { code: string }).code)
  ) {
    const objError = error as Record<string, unknown> & {
      code: string;
      message?: unknown;
    };
    return {
      ...objError,
      code: objError.code,
      message:
        typeof objError.message === "string"
          ? objError.message
          : "Generation failed",
    } as AppError;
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

  const ref = generateErrorRef();
  log.error("Internal application error (ref: {ref}): {error}", {
    ref,
    error: error instanceof Error ? (error.stack ?? error.message) : error,
  });

  return {
    code: ERROR_CODE.INTERNAL,
    message: `Something went wrong. (Ref: ${ref})`,
    ref,
  };
}
