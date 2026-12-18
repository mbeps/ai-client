import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { ChangeEvent } from "react";
import type { Attachment } from "@/types/attachment/attachment";

const mockGetLatestTranslation = vi.hoisted(() => vi.fn());
const mockGetTranslationRealtimeToken = vi.hoisted(() => vi.fn());
const mockExecuteTranslationRequest = vi.hoisted(() => vi.fn());
const mockUseUserModels = vi.hoisted(() => vi.fn());
const mockProcessAttachment = vi.hoisted(() => vi.fn());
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
  useUserModels: mockUseUserModels,
}));
vi.mock("@/lib/attachments/process-attachment", () => ({
  processAttachment: mockProcessAttachment,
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
    mockUseUserModels.mockReturnValue({
      models: [{ modelId: "gpt-4o", capVision: false, reasoningEffortFormat: "none" }],
      isLoading: false,
    });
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

  it("handles model loading and declines an empty translation", async () => {
    mockUseUserModels.mockReturnValue({ models: [], isLoading: true });
    const { result, rerender } = renderHook(useTranslationWorkflow);
    expect(result.current.hasNoModels).toBe(false);
    expect(result.current.canTranslate).toBe(false);
    mockUseUserModels.mockReturnValue({ models: [], isLoading: false });
    rerender();
    expect(result.current.hasNoModels).toBe(true);
    expect(result.current.isVisionModel).toBe(false);
    await act(() => result.current.handleTranslate());
    expect(mockExecuteTranslationRequest).not.toHaveBeenCalled();
  });

  it("hydrates persisted text, swaps an explicit language pair, and ignores a failed hydration", async () => {
    mockGetLatestTranslation.mockResolvedValueOnce({
      ok: true,
      value: {
        status: "completed", sourceText: "Hello", translatedText: "Bonjour",
        sourceLanguage: "English", targetLanguage: "French", modelId: "gpt-4o",
      },
    });
    const { result, unmount } = renderHook(useTranslationWorkflow);
    await waitFor(() => expect(result.current.translatedText).toBe("Bonjour"));
    act(() => result.current.swapLanguages());
    expect(result.current.sourceText).toBe("Bonjour");
    expect(result.current.translatedText).toBe("Hello");
    expect(result.current.targetLang.value).toBe("en");
    unmount();

    mockGetLatestTranslation.mockResolvedValueOnce({ ok: false, error: { code: "NOT_FOUND", message: "Not found" } });
    const second = renderHook(useTranslationWorkflow);
    await act(async () => {});
    expect(second.result.current.sourceText).toBe("");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(["reset", "unmount", "reject"] as const)(
    "ignores hydration that completes after %s",
    async (disposition) => {
      const { promise, resolve, reject } = Promise.withResolvers<unknown>();
      mockGetLatestTranslation.mockReturnValueOnce(promise);
      const { result, unmount } = renderHook(useTranslationWorkflow);
      const completed = { ok: true, value: { status: "completed", translatedText: "Stale" } };
      if (disposition === "unmount") unmount();
      if (disposition === "reset") act(() => result.current.handleReset());
      await act(async () => {
        if (disposition === "reject") reject(new Error("Unavailable"));
        else resolve(completed);
      });
      expect(result.current.translatedText).toBe("");
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("uses selected model capabilities for an image and subscribes to the active request", async () => {
    mockUseUserModels.mockReturnValue({
      models: [{ modelId: "vision", capVision: true, reasoningEffortFormat: "openai" }],
      isLoading: false,
    });
    const image: Attachment = {
      id: "photo", type: "image", name: "photo.png", size: 10,
      mimeType: "image/png", dataUrl: "data:image/png;base64,abc",
    };
    mockProcessAttachment.mockResolvedValueOnce(image);
    const { result } = renderHook(useTranslationWorkflow);
    const file = new File(["image"], "photo.png");
    const event = { target: { files: [file] } } as unknown as ChangeEvent<HTMLInputElement>;
    await act(() => result.current.handleFileSelect(event));
    expect(result.current.isVisionModel).toBe(true);
    expect(result.current.supportsReasoningEffort).toBe(true);
    expect(result.current.canTranslate).toBe(true);
    mockExecuteTranslationRequest.mockImplementationOnce(async ({ onSuccess }) => {
      onSuccess("active-translation");
    });
    await act(() => result.current.handleTranslate());
    expect(mockExecuteTranslationRequest).toHaveBeenCalledWith(expect.objectContaining({
      modelId: "vision", reasoningEffort: "medium", attachment: image,
    }));
    expect(mockSubscribe.mock.lastCall?.[0]).toMatchObject({ enabled: true });
    expect(result.current.canTranslate).toBe(false);
    await act(() => result.current.handleReset());
  });

  it("ends loading when the active translation fails", async () => {
    mockExecuteTranslationRequest.mockImplementationOnce(async ({ onError }) => onError());
    const { result } = renderHook(useTranslationWorkflow);
    act(() => result.current.setSourceText("Try again"));
    await act(() => result.current.handleTranslate());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.canTranslate).toBe(true);
  });

  it("drops an image when swapping a fixed pair but does not swap auto-detect", async () => {
    const image: Attachment = {
      id: "photo", type: "image", name: "photo.png", size: 10,
      mimeType: "image/png", dataUrl: "data:image/png;base64,abc",
    };
    mockProcessAttachment.mockResolvedValueOnce(image);
    const { result } = renderHook(useTranslationWorkflow);
    const file = new File(["image"], "photo.png");
    const event = { target: { files: [file] } } as unknown as ChangeEvent<HTMLInputElement>;
    await act(() => result.current.handleFileSelect(event));
    act(() => result.current.setSourceLangValue("auto"));
    act(() => result.current.swapLanguages());
    expect(result.current.attachment).toBe(image);
    act(() => result.current.setSourceLangValue("en"));
    act(() => result.current.swapLanguages());
    expect(result.current.attachment).toBeNull();
  });

  it.each([
    ["spreadsheet", "Spreadsheets are not supported for translation."],
    [new Error("File unreadable"), "File unreadable"],
    ["unknown failure", "Failed to process file"],
  ])("recovers from an unsuccessful file selection (%s)", async (response, message) => {
    if (response === "spreadsheet") {
      mockProcessAttachment.mockResolvedValueOnce({ type: "spreadsheet" });
    } else {
      mockProcessAttachment.mockRejectedValueOnce(response);
    }
    const { result } = renderHook(useTranslationWorkflow);
    const input = document.createElement("input");
    input.value = "chosen file";
    result.current.fileInputRef.current = input;
    await act(() => result.current.handleFileSelect({ target: { files: null } } as ChangeEvent<HTMLInputElement>));
    expect(mockProcessAttachment).not.toHaveBeenCalled();
    const file = new File(["contents"], "file.txt");
    const event = { target: { files: [file] } } as unknown as ChangeEvent<HTMLInputElement>;
    await act(() => result.current.handleFileSelect(event));
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(result.current.isExtracting).toBe(false);
    expect(result.current.attachment).toBeNull();
    expect(input).toHaveValue("");
  });
});
