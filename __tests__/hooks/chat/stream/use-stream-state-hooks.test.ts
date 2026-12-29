import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearInflightState } from "@/hooks/chat/stream/use-stream-inflight-state";
import { useStreamMountRejoin } from "@/hooks/chat/stream/use-stream-state-hooks";

const { mockIsChatGenerating, mockToastError } = vi.hoisted(() => ({
  mockIsChatGenerating: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/actions/chats/is-chat-generating", () => ({
  isChatGenerating: mockIsChatGenerating,
}));

vi.mock("@/hooks/chat/stream/use-stream-inflight-state", () => ({
  clearInflightState: vi.fn(),
  flushInflightState: vi.fn(),
  getHydrationEpoch: () => 0,
  restoreCachedStreamState: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: mockToastError } }));

function renderMountRejoin(syncFromDb = vi.fn().mockResolvedValue(true)) {
  const setIsStreaming = vi.fn();
  const refs = {
    checkedChatIdRef: { current: null },
    pendingRef: { current: { userMessageId: null, model: "", startTime: 0 } },
    rejoinedRef: { current: false },
    lastChunkTimeRef: { current: 0 },
    assistantMessageIdRef: { current: null },
  } as Parameters<typeof useStreamMountRejoin>[5];
  const setters = {
    setIsStreaming,
    setAssistantMessageId: vi.fn(),
    setStreamingContent: vi.fn(),
    setStreamingReasoning: vi.fn(),
    setStreamingTools: vi.fn(),
  };
  const view = renderHook(() =>
    useStreamMountRejoin(
      "chat-1",
      { id: "chat-1" } as Parameters<typeof useStreamMountRejoin>[1],
      { id: "msg-1", role: "user", content: "hi" } as Parameters<
        typeof useStreamMountRejoin
      >[2],
      false,
      syncFromDb,
      refs,
      setters,
    ),
  );
  return { ...view, setIsStreaming, syncFromDb };
}

describe("useStreamMountRejoin", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"])(
    "discards stale inflight state when the chat is inaccessible: %s",
    async (code) => {
      mockIsChatGenerating.mockResolvedValueOnce({
        ok: false,
        error: { code, message: "Chat is inaccessible" },
      });

      const { setIsStreaming, syncFromDb } = renderMountRejoin();

      await vi.waitFor(() => {
        expect(clearInflightState).toHaveBeenCalledWith("chat-1");
      });
      expect(setIsStreaming).not.toHaveBeenCalled();
      expect(syncFromDb).not.toHaveBeenCalled();
    },
  );

  it("suppresses the warning after unmount during status recovery", async () => {
    mockIsChatGenerating.mockResolvedValueOnce({
      ok: false,
      error: { code: "UPSTREAM_HTTP", message: "Run lookup unavailable" },
    });
    const sync = Promise.withResolvers<boolean>();
    const { unmount, syncFromDb } = renderMountRejoin(vi.fn(() => sync.promise));

    await vi.waitFor(() => expect(syncFromDb).toHaveBeenCalledOnce());
    unmount();
    await act(async () => sync.resolve(true));

    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("ignores isChatGenerating resolution after unmount (cancelled)", async () => {
    const generating = Promise.withResolvers<{ ok: true; value: boolean }>();
    mockIsChatGenerating.mockReturnValueOnce(generating.promise);
    const { unmount, setIsStreaming, syncFromDb } = renderMountRejoin();

    unmount();
    await act(async () => generating.resolve({ ok: true, value: true }));

    expect(setIsStreaming).not.toHaveBeenCalled();
    expect(syncFromDb).not.toHaveBeenCalled();
  });
});
