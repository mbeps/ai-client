import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "@/config/routes";
import { useApiError } from "@/hooks/use-api-error";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockPush = vi.fn();
const mockRouter = { push: mockPush };

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

import { toast } from "sonner";

describe("useApiError hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns false for general errors and shows fallbackMessage if provided", () => {
    const { result } = renderHook(() => useApiError());
    const handled = result.current.handleApiError(new Error("Test error"), "Fallback error");
    expect(handled).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Fallback error", {
      description: "Test error",
    });
  });

  it("returns false for general errors when no fallback message is provided", () => {
    const { result } = renderHook(() => useApiError());
    const handled = result.current.handleApiError(new Error("Test error"));
    expect(handled).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("handles string error messages", () => {
    const { result } = renderHook(() => useApiError());
    const handled = result.current.handleApiError("Simple string error", "Fallback");
    expect(handled).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Fallback", {
      description: "Simple string error",
    });
  });

  it("handles plain object errors with .error property", () => {
    const { result } = renderHook(() => useApiError());
    const handled = result.current.handleApiError({ error: "Something bad" });
    expect(handled).toBe(false);
  });

  it("handles plain object errors with .message property", () => {
    const { result } = renderHook(() => useApiError());
    const handled = result.current.handleApiError({ message: "Object message" });
    expect(handled).toBe(false);
  });

  it("handles empty plain object errors falling back to fallbackMessage or default", () => {
    const { result } = renderHook(() => useApiError());
    const handled1 = result.current.handleApiError({}, "Object fallback");
    expect(handled1).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Object fallback");

    const handled2 = result.current.handleApiError({});
    expect(handled2).toBe(false);
  });

  it("handles null / undefined / primitive non-string values", () => {
    const { result } = renderHook(() => useApiError());
    const handled1 = result.current.handleApiError(null, "Null error");
    expect(handled1).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Null error");

    const handled2 = result.current.handleApiError(12345);
    expect(handled2).toBe(false);
  });

  it("handles VISION_NOT_SUPPORTED", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.VISION_NOT_SUPPORTED, message: "No vision" };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Vision Not Supported", expect.objectContaining({
      description: expect.stringContaining("cannot see images"),
    }));
  });

  it("handles TOOLS_NOT_SUPPORTED", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.TOOLS_NOT_SUPPORTED, message: "No tools" };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Tools Not Supported", expect.objectContaining({
      description: expect.stringContaining("cannot use tools"),
    }));
  });

  it("handles RATE_LIMIT standard and openrouter credits variant with action click", () => {
    const { result } = renderHook(() => useApiError());
    const standardErr = { code: ERROR_CODE.RATE_LIMIT, message: "Too many requests" };
    expect(result.current.handleApiError(standardErr)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Rate Limit Reached", expect.objectContaining({
      action: expect.objectContaining({ label: "View Providers" }),
    }));
    const standardAction = (toast.error as any).mock.calls[0][1].action;
    standardAction.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);

    vi.clearAllMocks();
    const openRouterErr = { code: ERROR_CODE.RATE_LIMIT, message: "OpenRouter out of credits" };
    expect(result.current.handleApiError(openRouterErr)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Insufficient Credits", expect.objectContaining({
      action: expect.objectContaining({ label: "View Providers" }),
    }));
    const openRouterAction = (toast.error as any).mock.calls[0][1].action;
    openRouterAction.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);
  });

  it("handles UNAUTHORIZED and navigation action", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.UNAUTHORIZED, message: "Unauthorized" };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Session Expired", expect.objectContaining({
      action: expect.objectContaining({ label: "Log In" }),
    }));
    const action = (toast.error as any).mock.calls[0][1].action;
    action.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.AUTH.LOGIN.path);
  });

  it("handles MODEL_MALFORMED_ID with and without count", () => {
    const { result } = renderHook(() => useApiError());
    const errWithCount = { code: ERROR_CODE.MODEL_MALFORMED_ID, invalidCount: 3 };
    expect(result.current.handleApiError(errWithCount)).toBe(true);
    expect(toast.warning).toHaveBeenCalledWith(
      "Sync aborted: 3 model(s) have malformed IDs",
      expect.objectContaining({
        description:
          "No changes were saved because the provider returned models with missing or invalid IDs.",
      }),
    );

    const errWithoutCount = { code: ERROR_CODE.MODEL_MALFORMED_ID };
    expect(result.current.handleApiError(errWithoutCount)).toBe(true);
    expect(toast.warning).toHaveBeenCalledWith(
      "Sync aborted: some model(s) have malformed IDs",
      expect.objectContaining({
        description:
          "No changes were saved because the provider returned models with missing or invalid IDs.",
      }),
    );
  });

  it("handles ATTACHMENT_VISION_UNSUPPORTED", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED, message: "No vision for attachments" };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Image Upload Not Supported", expect.any(Object));
  });

  it("handles RAG_EXTRACTION_EMPTY", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.RAG_EXTRACTION_EMPTY, message: "Empty parsed document" };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Empty Document", { description: "Empty parsed document" });
  });

  it("handles PROVIDER_NOT_CONFIGURED with action navigation", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: ERROR_CODE.PROVIDER_NOT_CONFIGURED };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("No AI Providers Configured", expect.objectContaining({
      action: expect.objectContaining({ label: "Set up Providers" }),
    }));
    const action = (toast.error as any).mock.calls[0][1].action;
    action.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);
  });

  it("handles API key errors recognized by isApiKeyError with navigation to Providers settings", () => {
    const { result } = renderHook(() => useApiError());
    const msg = "API key not found for this provider. Please configure it in Settings > App.";
    const err = new Error(msg);
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(msg, expect.objectContaining({
      action: expect.objectContaining({ label: "Go to Providers" }),
    }));
    const action = (toast.error as any).mock.calls[0][1].action;
    action.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);
  });

  it("maintains referential identity of handleApiError across re-renders", () => {
    const { result, rerender } = renderHook(() => useApiError());
    const firstRef = result.current.handleApiError;
    rerender();
    const secondRef = result.current.handleApiError;
    expect(firstRef).toBe(secondRef);
  });

  it("returns false for unrecognized error codes and shows fallback message if provided", () => {
    const { result } = renderHook(() => useApiError());
    const err = { code: "SOME_UNKNOWN_CODE", message: "Unknown problem" };
    expect(result.current.handleApiError(err, "Fallback message")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Fallback message");
  });

  it("does not toast an untrusted wire message without a fallback", () => {
    const { result } = renderHook(() => useApiError());

    expect(result.current.handleApiError({
      code: "UNKNOWN_CODE",
      message: "Untrusted wire message",
    })).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    { ref: "abcd1234", message: "Please try again", shown: "Please try again (Ref: abcd1234)" },
    { ref: "abcd1234", message: "Failure abcd1234", shown: "Failure abcd1234" },
    { ref: "invalid", message: "Please try again", shown: "Please try again" },
    { ref: undefined, message: "Please try again", shown: "Please try again" },
  ])("only appends a valid internal reference once: $ref / $message", ({ ref, message, shown }) => {
    const { result } = renderHook(() => useApiError());

    expect(result.current.handleApiError({ code: ERROR_CODE.INTERNAL, message, ref }, "Request failed")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Request failed", { description: shown });
  });

  it("handles plain AppError result objects with dynamic code handlers", () => {
    const { result } = renderHook(() => useApiError());
    const err = {
      code: ERROR_CODE.MODEL_MALFORMED_ID,
      message: "Malformed model IDs detected",
      invalidCount: 5,
    };
    expect(result.current.handleApiError(err)).toBe(true);
    expect(toast.warning).toHaveBeenCalledWith(
      "Sync aborted: 5 model(s) have malformed IDs",
      expect.objectContaining({
        description:
          "No changes were saved because the provider returned models with missing or invalid IDs.",
      }),
    );
  });

  it("handles AppException instances with dynamic code handlers and payload fields", () => {
    const { result } = renderHook(() => useApiError());
    const exception = new AppException({
      code: ERROR_CODE.MODEL_MALFORMED_ID,
      message: "Malformed model IDs detected",
      invalidCount: 4,
    });
    expect(result.current.handleApiError(exception)).toBe(true);
    expect(toast.warning).toHaveBeenCalledWith(
      "Sync aborted: 4 model(s) have malformed IDs",
      expect.objectContaining({
        description:
          "No changes were saved because the provider returned models with missing or invalid IDs.",
      }),
    );
  });

  it("handles AppException instances with static code handlers", () => {
    const { result } = renderHook(() => useApiError());
    const exception = new AppException({
      code: ERROR_CODE.VISION_NOT_SUPPORTED,
      message: "Vision is not supported",
    });
    expect(result.current.handleApiError(exception)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      "Vision Not Supported",
      expect.objectContaining({
        description: expect.stringContaining("cannot see images"),
      }),
    );
  });

  it("safely unwraps nested { ok: false, error: { code, message } } objects without TypeError", () => {
    const { result } = renderHook(() => useApiError());
    const nestedResultError = {
      ok: false,
      error: {
        code: ERROR_CODE.RATE_LIMIT,
        message: "OpenRouter free-models-per-day limit reached",
      },
    };
    expect(result.current.handleApiError(nestedResultError)).toBe(true);
    expect(toast.error).toHaveBeenCalled();

    const unknownNested = {
      ok: false,
      error: {
        code: "UNKNOWN_NESTED",
        message: "Some unknown error",
      },
    };
    expect(() =>
      result.current.handleApiError(unknownNested, "Fallback"),
    ).not.toThrow();
  });

  it("handles INVALID_API_KEY and PROVIDER_KEY_CORRUPTED with Go to Providers action", () => {
    const { result } = renderHook(() => useApiError());

    expect(
      result.current.handleApiError({
        code: ERROR_CODE.INVALID_API_KEY,
        message: "API key rejected",
      }),
    ).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      "Invalid API Key",
      expect.objectContaining({
        description: "API key rejected",
        action: expect.objectContaining({ label: "Go to Providers" }),
      }),
    );
    const invalidKeyAction = (toast.error as any).mock.calls[0][1].action;
    invalidKeyAction.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);

    vi.clearAllMocks();

    expect(
      result.current.handleApiError({
        code: ERROR_CODE.PROVIDER_KEY_CORRUPTED,
        message: "Key decryption failed",
      }),
    ).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      "Provider API Key Corrupted",
      expect.objectContaining({
        description: "Key decryption failed",
        action: expect.objectContaining({ label: "Go to Providers" }),
      }),
    );
    const corruptedAction = (toast.error as any).mock.calls[0][1].action;
    corruptedAction.onClick();
    expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);
  });

  it("handles RATE_LIMIT with numeric retryAfterSeconds by formatting countdown and omitting View Providers", () => {
    const { result } = renderHook(() => useApiError());
    expect(
      result.current.handleApiError({
        code: ERROR_CODE.RATE_LIMIT,
        message: "Too many requests.",
        retryAfterSeconds: 30,
      }),
    ).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("Rate Limit Reached", {
      description: "Too many requests. Try again in 30s.",
    });
  });

  it("extracts nested error codes from Error instances and falls back when nested object omits code/message", () => {
    const { result } = renderHook(() => useApiError());
    const errWithNested = Object.assign(new Error("Session lost"), {
      error: { code: ERROR_CODE.UNAUTHORIZED },
    });
    expect(result.current.handleApiError(errWithNested)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      "Session Expired",
      expect.any(Object),
    );

    vi.clearAllMocks();
    const objWithEmptyNested = {
      code: ERROR_CODE.UNAUTHORIZED,
      message: "Fallback object message",
      error: { message: "" },
    };
    expect(result.current.handleApiError(objWithEmptyNested)).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      "Session Expired",
      expect.any(Object),
    );
  });
});

