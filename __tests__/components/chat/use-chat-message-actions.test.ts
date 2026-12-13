import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatMessageActions } from "@/components/chat/use-chat-message-actions";

const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
  },
}));

describe("useChatMessageActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("catches rejected deleteMessageDb promises and shows an error toast", async () => {
    const deleteMessageDb = vi
      .fn()
      .mockRejectedValueOnce(new Error("Delete failed"))
      .mockRejectedValueOnce("non-error");

    const { result } = renderHook(() =>
      useChatMessageActions({
        chatId: "chat-1",
        isStreaming: false,
        streamResponse: vi.fn(),
        deleteMessageDb,
        setCurrentLeafDb: vi.fn(),
      }),
    );

    await act(async () => {
      result.current.handleDelete("msg-1");
    });
    expect(mockToastError).toHaveBeenCalledWith("Delete failed");

    await act(async () => {
      result.current.handleDelete("msg-2");
    });
    expect(mockToastError).toHaveBeenCalledWith("Failed to delete message");
  });
});
