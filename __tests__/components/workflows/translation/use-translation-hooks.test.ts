import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

const mockGetLatestTranslation = vi.hoisted(() => vi.fn());
const mockGetTranslationRealtimeToken = vi.hoisted(() => vi.fn());
const mockExecuteTranslationRequest = vi.hoisted(() => vi.fn());
const mockSubscribe = vi.hoisted(() => vi.fn());
const mockRealtimeState = vi.hoisted(() => ({
  messages: { all: [] as Array<{ data?: unknown }> },
  error: null as unknown,
  connectionStatus: "closed" as string,
}));

vi.mock("inngest/react", () => ({
  useRealtime: (options: unknown) => {
    mockSubscribe(options);
    return mockRealtimeState;
  },
}));
vi.mock("@/actions/workflows/get-latest-translation", () => ({
  getLatestTranslationAction: mockGetLatestTranslation,
}));
vi.mock("@/actions/workflows/get-translation-realtime-token", () => ({
  getTranslationRealtimeToken: mockGetTranslationRealtimeToken,
}));
vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({ handleApiError: vi.fn() }),
}));
vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: () => ({
    models: [{ modelId: "gpt-4o", capVision: false, reasoningEffortFormat: "none" }],
    isLoading: false,
  }),
}));
vi.mock("@/components/workflows/translation/translation-helpers", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/components/workflows/translation/translation-helpers")
  >();
  return {
    ...actual,
    executeTranslationRequest: mockExecuteTranslationRequest,
  };
});
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { useTranslationRealtimeStream } from "@/components/workflows/translation/use-translation-realtime-stream";
import { useTranslationWorkflow } from "@/components/workflows/translation/use-translation-workflow";

describe("Translation Hooks Lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRealtimeState.messages = { all: [] };
    mockRealtimeState.error = null;
    mockRealtimeState.connectionStatus = "closed";
    mockGetLatestTranslation.mockResolvedValue({ ok: true, value: null });
  });

  it("requests a token only for the active translation", async () => {
    const setTranslatedText = vi.fn();
    const setIsLoading = vi.fn();
    const { rerender } = renderHook(
      ({ id }) =>
        useTranslationRealtimeStream({
          activeTranslationId: id,
          isLoading: true,
          setTranslatedText,
          setIsLoading,
        }),
      { initialProps: { id: null as string | null } },
    );
    const options = () => mockSubscribe.mock.lastCall?.[0];
    expect(options().enabled).toBe(false);
    await expect(options().token()).rejects.toThrow("No active translation");
    expect(mockGetTranslationRealtimeToken).not.toHaveBeenCalled();
    rerender({ id: "translation-1" });
    expect(options().enabled).toBe(true);
    mockGetTranslationRealtimeToken
      .mockResolvedValueOnce({ ok: false, error: { message: "Token refused" } })
      .mockResolvedValueOnce({ ok: true, value: "fixture-token" });
    await expect(options().token()).rejects.toThrow("Token refused");
    await expect(options().token()).resolves.toBe("fixture-token");
    expect(mockGetTranslationRealtimeToken).toHaveBeenLastCalledWith(
      "translation-1",
    );
  });

  it.each([
    [{ status: "completed", translatedText: "Bonjour" }, "Bonjour", undefined],
    [{ status: "completed", translatedText: "" }, undefined, undefined],
    [
      { status: "failed", errorMessage: "Translation stopped" },
      undefined,
      "Translation stopped",
    ],
    [{ status: "failed", errorMessage: "" }, undefined, "Translation failed"],
    [{ status: "running" }, undefined, "Stream interrupted"],
  ])(
    "reconciles %o after an interrupted subscription",
    async (record, text, message) => {
      mockRealtimeState.error = new Error("Stream interrupted");
      mockGetLatestTranslation.mockResolvedValueOnce({
        ok: true,
        value: { id: "translation-1", ...record },
      });
      const setTranslatedText = vi.fn();
      const setIsLoading = vi.fn();
      renderHook(() =>
        useTranslationRealtimeStream({
          activeTranslationId: "translation-1",
          isLoading: true,
          setTranslatedText,
          setIsLoading,
        }),
      );
      await waitFor(() => expect(setIsLoading).toHaveBeenCalledWith(false));
      if (text) expect(setTranslatedText).toHaveBeenCalledWith(text);
      else expect(setTranslatedText).not.toHaveBeenCalled();
      if (message) expect(toast.error).toHaveBeenCalledWith(message);
      else expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("does not overwrite a different translation after a stream failure", async () => {
    mockRealtimeState.error = "connection closed";
    mockGetLatestTranslation.mockResolvedValueOnce({
      ok: true,
      value: {
        id: "different",
        status: "completed",
        translatedText: "Wrong run",
      },
    });
    const setTranslatedText = vi.fn();
    const setIsLoading = vi.fn();
    renderHook(() =>
      useTranslationRealtimeStream({
        activeTranslationId: "translation-1",
        isLoading: true,
        setTranslatedText,
        setIsLoading,
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Translation stream error"),
    );
    expect(setTranslatedText).not.toHaveBeenCalled();
    expect(setIsLoading).toHaveBeenCalledWith(false);
  });

  it("ignores malformed stream messages and suppresses late errors after cleanup", async () => {
    mockRealtimeState.error = new Error("Stream disconnected");
    mockRealtimeState.messages = {
      all: [null, "not an event", {}] as Array<{ data?: unknown }>,
    };
    let reject!: (reason: unknown) => void;
    mockGetLatestTranslation.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    const setTranslatedText = vi.fn();
    const setIsLoading = vi.fn();
    const { unmount } = renderHook(() =>
      useTranslationRealtimeStream({
        activeTranslationId: "translation-1",
        isLoading: true,
        setTranslatedText,
        setIsLoading,
      }),
    );
    expect(setTranslatedText).not.toHaveBeenCalled();
    unmount();
    await act(async () => {
      reject(new Error("Database unavailable"));
    });
    expect(setIsLoading).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("does not reconcile when an error arrives without an active translation", async () => {
    mockRealtimeState.error = new Error("Stream disconnected");
    const setIsLoading = vi.fn();
    renderHook(() =>
      useTranslationRealtimeStream({
        activeTranslationId: null,
        isLoading: true,
        setTranslatedText: vi.fn(),
        setIsLoading,
      }),
    );
    await waitFor(() => expect(setIsLoading).toHaveBeenCalledWith(false));
    expect(mockGetLatestTranslation).not.toHaveBeenCalled();
  });

  it("polls while active, coalesces in-flight checks and stops when unmounted", async () => {
    vi.useFakeTimers();
    try {
      mockRealtimeState.connectionStatus = "open";
      let finish!: (value: unknown) => void;
      mockGetLatestTranslation.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      const { unmount } = renderHook(() =>
        useTranslationRealtimeStream({
          activeTranslationId: "translation-1",
          isLoading: true,
          setTranslatedText: vi.fn(),
          setIsLoading: vi.fn(),
        }),
      );
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(mockGetLatestTranslation).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish({ ok: true, value: null });
      });
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(mockGetLatestTranslation).toHaveBeenCalledTimes(2);
      unmount();
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(mockGetLatestTranslation).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("useTranslationRealtimeStream deduplicates messages via WeakSet and resets on activeTranslationId change", () => {
    const setTranslatedText = vi.fn();
    const setIsLoading = vi.fn();

    const deltaMsg = { data: { type: "text-delta", text: "Bonjour" } };
    mockRealtimeState.messages = { all: [deltaMsg] };

    const { rerender } = renderHook(
      ({ id }) =>
        useTranslationRealtimeStream({
          activeTranslationId: id,
          isLoading: true,
          setTranslatedText,
          setIsLoading,
        }),
      { initialProps: { id: "t-1" as string | null } },
    );

    expect(setTranslatedText).toHaveBeenCalledTimes(1);

    // The subscription can send a fresh history array containing the same message.
    mockRealtimeState.messages = { all: [deltaMsg] };
    rerender({ id: "t-1" });
    expect(setTranslatedText).toHaveBeenCalledTimes(1);

    // Switching activeTranslationId resets WeakSet so new stream messages process cleanly
    const nextMsg = { data: { type: "text-delta", text: "Hola" } };
    mockRealtimeState.messages = { all: [nextMsg] };
    rerender({ id: "t-2" });
    expect(setTranslatedText).toHaveBeenCalledTimes(2);
  });

  it("useTranslationWorkflow ignores stale executeTranslationRequest callbacks after handleReset", async () => {
    let capturedCallbacks: {
      onSuccess?: (id: string) => void;
      onError?: () => void;
    } = {};

    mockExecuteTranslationRequest.mockImplementationOnce(
      async (params: {
        onSuccess?: (id: string) => void;
        onError?: () => void;
      }) => {
        capturedCallbacks = params;
      },
    );

    const { result } = renderHook(() => useTranslationWorkflow());

    act(() => {
      result.current.setSourceText("Hello world");
    });

    let translatePromise!: Promise<void>;
    act(() => {
      translatePromise = result.current.handleTranslate();
    });

    await waitFor(() => expect(mockExecuteTranslationRequest).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.handleReset();
    });

    act(() => {
      capturedCallbacks.onSuccess?.("stale-translation-id");
      capturedCallbacks.onError?.();
    });

    await act(async () => {
      await translatePromise;
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.sourceText).toBe("");
  });
});
