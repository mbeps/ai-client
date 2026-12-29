import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetLatestTranslation = vi.hoisted(() => vi.fn());
const mockGetTranslationRealtimeToken = vi.hoisted(() => vi.fn());
const mockExecuteTranslationRequest = vi.hoisted(() => vi.fn());
const mockRealtimeState = vi.hoisted(() => ({
  messages: { all: [] as Array<{ data?: unknown }> },
  error: null as unknown,
  connectionStatus: "closed" as string,
}));

vi.mock("inngest/react", () => ({
  useRealtime: () => mockRealtimeState,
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
const mockUseUserModels = vi.hoisted(() => vi.fn());
const mockProcessAttachment = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-user-models", () => ({ useUserModels: mockUseUserModels }));
vi.mock("@/lib/attachments/process-attachment", () => ({ processAttachment: mockProcessAttachment }));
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
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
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

    // Same object identity is ignored on re-render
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
  it("reuses a submission ID after an unconfirmed send and renews it after success", async () => {
    mockUseUserModels.mockReturnValue({
      models: [{ modelId: "reasoner", capVision: true, reasoningEffortFormat: "openai" }], isLoading: false,
    });
    mockExecuteTranslationRequest
      .mockImplementationOnce(async (params) => params.onError())
      .mockImplementationOnce(async (params) => params.onSuccess("translation-1"))
      .mockImplementationOnce(async (params) => params.onError());
    const { result } = renderHook(() => useTranslationWorkflow());
    act(() => result.current.setSourceText("Hello"));
    await act(async () => result.current.handleTranslate());
    expect(result.current.isLoading).toBe(false);
    await act(async () => result.current.handleTranslate());
    await act(async () => result.current.handleTranslate());
    const [first, retry, next] = mockExecuteTranslationRequest.mock.calls.map(([params]) => params);
    expect(first.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.reasoningEffort).toBe("medium");
    expect(retry.requestId).toBe(first.requestId);
    expect(next.requestId).not.toBe(first.requestId);
  });

  it.each([true, false])("disables submission with no models (loading=%s)", async (isLoading) => {
    mockUseUserModels.mockReturnValue({ models: [], isLoading });
    const { result } = renderHook(() => useTranslationWorkflow());
    expect(result.current.canTranslate).toBe(false);
    await act(async () => result.current.handleTranslate());
    expect(mockExecuteTranslationRequest).not.toHaveBeenCalled();
    act(() => result.current.setSourceText("Draft"));
    expect(result.current.canTranslate).toBe(false);
  });

  it("hydrates prior results and swaps language fields", async () => {
    mockGetLatestTranslation.mockResolvedValue({
      ok: true, value: {
        id: "old", status: "completed", sourceLanguage: "English", targetLanguage: "French",
        sourceText: "Hello", translatedText: "Bonjour",
      },
    });
    const { result } = renderHook(() => useTranslationWorkflow());
    await waitFor(() => expect(result.current.translatedText).toBe("Bonjour"));
    act(() => result.current.swapLanguages());
    expect(result.current.sourceLang.label).toBe("French");
    expect(result.current.sourceText).toBe("Bonjour");
  });

  it("handles attachment selection, errors and image-only translation", async () => {
    mockGetLatestTranslation.mockRejectedValueOnce(new Error("Temporary outage"));
    const { result } = renderHook(() => useTranslationWorkflow());
    act(() => result.current.swapLanguages()); // Auto cannot be swapped.
    const input = document.createElement("input");
    const file = new File(["fixture"], "test.png");
    const changeEvent = (files: File[]) => ({ target: { files } }) as unknown as React.ChangeEvent<HTMLInputElement>;
    await act(async () => result.current.handleFileSelect(changeEvent([])));
    expect(mockProcessAttachment).not.toHaveBeenCalled();

    let finish!: (attachment: unknown) => void;
    mockProcessAttachment.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    let selecting!: Promise<void>;
    act(() => { selecting = result.current.handleFileSelect(changeEvent([file])); });
    expect(result.current.isExtracting).toBe(true);
    expect(result.current.canTranslate).toBe(false);
    await act(async () => { finish({ type: "spreadsheet" }); await selecting; });
    expect(result.current.attachment).toBeNull();

    result.current.fileInputRef.current = input;
    mockProcessAttachment.mockRejectedValueOnce(new Error("Decode failed")).mockRejectedValueOnce(null);
    await act(async () => result.current.handleFileSelect(changeEvent([file])));
    await act(async () => result.current.handleFileSelect(changeEvent([file])));

    mockProcessAttachment.mockResolvedValueOnce({ type: "image", name: "test.png" });
    await act(async () => result.current.handleFileSelect(changeEvent([file])));
    expect(result.current.canTranslate).toBe(true);
    mockExecuteTranslationRequest.mockImplementationOnce(async (params) => params.onError());
    await act(async () => result.current.handleTranslate());
    expect(mockExecuteTranslationRequest).toHaveBeenCalledWith(expect.objectContaining({
      attachment: expect.objectContaining({ type: "image" }),
    }));
    act(() => result.current.setSourceLangValue("en"));
    act(() => result.current.swapLanguages());
    expect(result.current.attachment).toBeNull();
  });

});
