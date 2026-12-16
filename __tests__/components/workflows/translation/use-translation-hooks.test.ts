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
});
