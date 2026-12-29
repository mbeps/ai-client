import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";
import { ROUTES } from "@/config/routes";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isApiKeyError } from "@/lib/error/is-api-key-error";
import type { AppError } from "@/types/error/app-error";

/**
 * Extracted normalized error representation.
 *
 * @author Maruf Bepary
 */
interface ExtractedErrorInfo {
  code?: string;
  message: string;
  raw: Record<string, unknown> | null;
}

/**
 * Toast notification configuration for static error codes.
 *
 * @author Maruf Bepary
 */
interface StaticToastConfig {
  type: "error" | "warning";
  title: string;
  description: string;
}

/**
 * Handler for dynamic error codes requiring route transitions or interpolated messages.
 *
 * @author Maruf Bepary
 */
type DynamicToastHandler = (
  router: { push: (href: string) => void },
  message: string,
  raw: Record<string, unknown> | null,
) => void;

/**
 * Displays error toast for rate limit or credit exhaustion with a provider settings action.
 *
 * @param router - Next.js router instance for action button navigation
 * @param message - Raw error message to inspect for credits or rate limit phrasing
 * @author Maruf Bepary
 */
function handleRateLimitToast(
  router: { push: (href: string) => void },
  message: string,
  raw: Record<string, unknown> | null,
): void {
  const isCredits =
    message.toLowerCase().includes("openrouter") &&
    message.toLowerCase().includes("credits");
  const retryAfterSeconds =
    typeof raw?.retryAfterSeconds === "number" && raw.retryAfterSeconds > 0
      ? Math.ceil(raw.retryAfterSeconds)
      : null;
  const description = retryAfterSeconds
    ? `${message} Try again in ${retryAfterSeconds}s.`
    : message;

  toast.error(isCredits ? "Insufficient Credits" : "Rate Limit Reached", {
    description,
    ...(retryAfterSeconds === null
      ? {
          action: {
            label: "View Providers",
            onClick: () => router.push(ROUTES.SETTINGS.PROVIDERS.path),
          },
        }
      : {}),
  });
}

const ERROR_PRESENTATION = {
  [ERROR_CODE.VISION_NOT_SUPPORTED]: {
    type: "error",
    title: "Vision Not Supported",
    description:
      "The selected model cannot see images. Please switch to a vision-enabled model.",
  },
  [ERROR_CODE.TOOLS_NOT_SUPPORTED]: {
    type: "error",
    title: "Tools Not Supported",
    description:
      "The selected model cannot use tools. Please switch to a model that supports tool calling.",
  },
  [ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED]: {
    type: "error",
    title: "Image Upload Not Supported",
    description:
      "The selected model does not support image analysis. Please switch to a vision-enabled model.",
  },
  [ERROR_CODE.CONTENT_FILTER]: null,
  [ERROR_CODE.CONTEXT_WINDOW_EXCEEDED]: null,
  [ERROR_CODE.INVALID_ARTIFACT_FORMAT]: null,
  [ERROR_CODE.KB_NOT_READY]: null,
  [ERROR_CODE.NOT_FOUND]: null,
  [ERROR_CODE.FORBIDDEN]: null,
  [ERROR_CODE.INVALID_INPUT]: null,
  [ERROR_CODE.CONFLICT]: null,
  [ERROR_CODE.INTERNAL]: null,
  [ERROR_CODE.UNSUPPORTED_FILE_TYPE]: null,
  [ERROR_CODE.FILE_TOO_LARGE]: null,
  [ERROR_CODE.STORAGE_LIMIT_EXCEEDED]: null,
  [ERROR_CODE.UPSTREAM_HTTP]: null,
  [ERROR_CODE.MODEL_MALFORMED_ID]: (_router, _message, raw) => {
    const invalidCount =
      typeof raw?.invalidCount === "number" &&
      Number.isSafeInteger(raw.invalidCount) &&
      raw.invalidCount >= 0
        ? raw.invalidCount
        : "some";
    toast.warning(`Sync aborted: ${invalidCount} model(s) have malformed IDs`, {
      description:
        "No changes were saved because the provider returned models with missing or invalid IDs.",
    });
  },
  [ERROR_CODE.RATE_LIMIT]: handleRateLimitToast,
  [ERROR_CODE.INVALID_API_KEY]: (router, message) => {
    toast.error("Invalid API Key", {
      description: message,
      action: {
        label: "Go to Providers",
        onClick: () => router.push(ROUTES.SETTINGS.PROVIDERS.path),
      },
    });
  },
  [ERROR_CODE.PROVIDER_KEY_CORRUPTED]: (router, message) => {
    toast.error("Provider API Key Corrupted", {
      description: message,
      action: {
        label: "Go to Providers",
        onClick: () => router.push(ROUTES.SETTINGS.PROVIDERS.path),
      },
    });
  },
  [ERROR_CODE.UNAUTHORIZED]: (router) => {
    toast.error("Session Expired", {
      description: "Your session has expired. Please log in again.",
      action: {
        label: "Log In",
        onClick: () => router.push(ROUTES.AUTH.LOGIN.path),
      },
    });
  },
  [ERROR_CODE.PROVIDER_NOT_CONFIGURED]: (router) => {
    toast.error("No AI Providers Configured", {
      description:
        "Please set up an AI provider and enable at least one model to start chatting.",
      action: {
        label: "Set up Providers",
        onClick: () => router.push(ROUTES.SETTINGS.PROVIDERS.path),
      },
    });
  },
  [ERROR_CODE.RAG_EXTRACTION_EMPTY]: (_router, message) => {
    toast.error("Empty Document", { description: message });
  },
} satisfies Record<
  AppError["code"],
  StaticToastConfig | DynamicToastHandler | null
>;

/**
 * Resolves message text from a plain error object.
 *
 * @param raw - Error object containing potential error/message fields
 * @param fallback - Fallback message string if fields are missing
 * @returns Resolved error message text
 * @author Maruf Bepary
 */
function resolveObjectErrorMessage(
  raw: Record<string, unknown>,
  fallback: string,
): string {
  if (typeof raw.error === "string" && raw.error) return raw.error;
  if (typeof raw.message === "string" && raw.message) return raw.message;
  return fallback;
}

/**
 * Normalizes error code, message, and original payload from an unknown error value.
 *
 * @param error - Unknown error thrown or rejected
 * @param fallbackMessage - Optional default message
 * @returns Normalized error structure
 * @author Maruf Bepary
 */
function extractErrorInfo(
  error: unknown,
  fallbackMessage?: string,
): ExtractedErrorInfo {
  const fallback = fallbackMessage ?? "An error occurred";

  if (error instanceof Error) {
    const raw = error as unknown as Record<string, unknown>;
    const nestedErr =
      raw.error && typeof raw.error === "object"
        ? (raw.error as Record<string, unknown>)
        : null;
    const code =
      (typeof raw.code === "string" ? raw.code : undefined) ??
      (typeof nestedErr?.code === "string" ? nestedErr.code : undefined);
    const errorPayload = nestedErr ?? raw;
    return {
      code,
      message: error.message,
      raw: errorPayload,
    };
  }

  if (typeof error === "string") {
    return { message: error, raw: null };
  }

  if (error && typeof error === "object") {
    const raw = error as Record<string, unknown>;
    const nested =
      raw.error && typeof raw.error === "object"
        ? (raw.error as Record<string, unknown>)
        : null;
    const rawCode = typeof raw.code === "string" ? raw.code : undefined;
    if (nested) {
      return {
        code: typeof nested.code === "string" ? nested.code : rawCode,
        message:
          typeof nested.message === "string" && nested.message
            ? nested.message
            : resolveObjectErrorMessage(raw, fallback),
        raw: nested,
      };
    }
    return {
      code: rawCode,
      message: resolveObjectErrorMessage(raw, fallback),
      raw,
    };
  }

  return { message: fallback, raw: null };
}

function isKnownCode(code: string): code is AppError["code"] {
  return Object.hasOwn(ERROR_PRESENTATION, code);
}

/**
 * Centralises API error handling with feature-specific error codes and user feedback.
 * Detects capability errors (vision, tools, reasoning, structured output),
 * model sync limits, API key errors, rate limits, and authorization failures.
 * Automatically shows toast notifications with actionable guidance.
 *
 * Side effects: Displays toast notifications, navigates to settings on API key error.
 *
 * @returns Object with handleApiError method for processing API error responses.
 * @throws No exceptions thrown; errors are handled and returned as boolean flags.
 * @see useEntityOptions for entity mutation error handling.
 * @see https://sonner.emilkowal.ski for toast notification patterns.
 * @author Maruf Bepary
 */
export function useApiError() {
  const router = useRouter();

  /**
   * Checks if an error is a recognized API/capability/key error and shows an appropriate toast.
   *
   * @param error - The error object or message string to check.
   * @param fallbackMessage - Optional message to show if error is not handled by specific code.
   * @returns True if the error was handled as a recognized API/code error, false otherwise.
   */
  const handleApiError = useCallback(
    (error: unknown, fallbackMessage?: string) => {
      const {
        code,
        message: rawMessage,
        raw,
      } = extractErrorInfo(error, fallbackMessage);
      let message = rawMessage;

      if (code && !isKnownCode(code)) {
        // Unknown transport codes must not surface an arbitrary wire message.
        message = fallbackMessage ?? "An error occurred";
      } else if (code && isKnownCode(code)) {
        const presentation = ERROR_PRESENTATION[code];
        if (typeof presentation === "function") {
          presentation(router, message, raw);
          return true;
        }
        if (presentation) {
          toast[presentation.type](presentation.title, {
            description: presentation.description,
          });
          return true;
        }
        const ref = raw?.ref;
        if (
          code === ERROR_CODE.INTERNAL &&
          typeof ref === "string" &&
          /^[a-f0-9]{8}$/.test(ref) &&
          !message.includes(ref)
        ) {
          message = `${message} (Ref: ${ref})`;
        }
      }

      if (isApiKeyError(message)) {
        toast.error(message, {
          action: {
            label: "Go to Providers",
            onClick: () => router.push(ROUTES.SETTINGS.PROVIDERS.path),
          },
        });
        return true;
      }

      if (fallbackMessage) {
        if (message && message !== fallbackMessage) {
          toast.error(fallbackMessage, { description: message });
        } else {
          toast.error(fallbackMessage);
        }
      }

      return false;
    },
    [router],
  );

  return { handleApiError };
}
