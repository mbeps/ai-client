import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockIsChatGenerating = vi.hoisted(() => vi.fn());
vi.mock("@/actions/chats/is-chat-generating", () => ({
  isChatGenerating: mockIsChatGenerating,
}));

vi.mock("@/hooks/chat/stream/use-stream-inflight-state", () => ({
  clearInflightState: vi.fn(),
  flushInflightState: vi.fn(),
  getHydrationEpoch: () => 0,
  restoreCachedStreamState: vi.fn(),
}));

import { useStreamMountRejoin } from "@/hooks/chat/stream/use-stream-state-hooks";

describe("useStreamMountRejoin", () => {
  it("ignores isChatGenerating resolution after unmount (cancelled)", async () => {
    let resolveGenerating!: (val: { ok: true; value: boolean }) => void;
    mockIsChatGenerating.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGenerating = resolve;
      }),
    );

    const setIsStreaming = vi.fn();
    const syncFromDb = vi.fn().mockResolvedValue(true);
    const refs = {
      checkedChatIdRef: { current: null },
      pendingRef: { current: { userMessageId: null, model: "", startTime: 0 } },
      rejoinedRef: { current: false },
      lastChunkTimeRef: { current: 0 },
      assistantMessageIdRef: { current: null },
    } as any;
    const setters = {
      setIsStreaming,
      setAssistantMessageId: vi.fn(),
      setStreamingContent: vi.fn(),
      setStreamingReasoning: vi.fn(),
      setStreamingTools: vi.fn(),
    } as any;

    const { unmount } = renderHook(() =>
      useStreamMountRejoin(
        "chat-1",
        { id: "chat-1" } as any,
        { id: "msg-1", role: "user", content: "hi" } as any,
        false,
        syncFromDb,
        refs,
        setters,
      ),
    );

    unmount();

    await act(async () => {
      resolveGenerating({ ok: true, value: true });
    });

    expect(setIsStreaming).not.toHaveBeenCalled();
    expect(syncFromDb).not.toHaveBeenCalled();
  });
});
