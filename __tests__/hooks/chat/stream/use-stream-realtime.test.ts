import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const mockGetChatRealtimeToken = vi.hoisted(() => vi.fn());
const mockUseInngestRealtimeMessages = vi.hoisted(() => vi.fn());

vi.mock("@/actions/chats/chat-realtime-token", () => ({
  getChatRealtimeToken: mockGetChatRealtimeToken,
}));

vi.mock("@/hooks/use-inngest-realtime-messages", () => ({
  useInngestRealtimeMessages: mockUseInngestRealtimeMessages,
}));

import { useStreamRealtimeChannel } from "@/hooks/chat/stream/use-stream-realtime";

describe("useStreamRealtimeChannel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseInngestRealtimeMessages.mockReturnValue({
      messages: { all: [], delta: [] },
      error: null,
      connectionStatus: "open",
    });
  });

  it("preserves error.code and defers access-denied handling to useInngestRealtimeMessages", async () => {
    const setChatNotFound = vi.fn();
    const resetStreamingState = vi.fn();
    mockGetChatRealtimeToken.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Forbidden" },
    });

    renderHook(() =>
      useStreamRealtimeChannel(
        "chat-1",
        false,
        setChatNotFound,
        resetStreamingState,
        vi.fn(),
      ),
    );

    const opts = mockUseInngestRealtimeMessages.mock.calls[0]?.[0];
    await expect(opts.token()).rejects.toMatchObject({
      message: "Forbidden",
      code: ERROR_CODE.FORBIDDEN,
    });

    expect(setChatNotFound).not.toHaveBeenCalled();
    expect(resetStreamingState).not.toHaveBeenCalled();

    // Shared hook invokes onAccessDenied once
    opts.onAccessDenied();
    expect(setChatNotFound).toHaveBeenCalledWith(true);
    expect(resetStreamingState).toHaveBeenCalledTimes(1);
  });

  it("returns token value on success and rejects empty chatId", async () => {
    mockGetChatRealtimeToken.mockResolvedValueOnce({
      ok: true,
      value: { token: "rt-tok" },
    });

    const { rerender } = renderHook(
      ({ chatId }) =>
        useStreamRealtimeChannel(chatId, false, vi.fn(), vi.fn(), vi.fn()),
      { initialProps: { chatId: "chat-1" } },
    );

    const firstOpts = mockUseInngestRealtimeMessages.mock.calls[0]?.[0];
    await expect(firstOpts.token()).resolves.toEqual({ token: "rt-tok" });

    rerender({ chatId: "" });
    const emptyOpts = mockUseInngestRealtimeMessages.mock.calls[1]?.[0];
    expect(emptyOpts.enabled).toBe(false);
    await expect(emptyOpts.token()).rejects.toThrow("No chatId");
  });
});
