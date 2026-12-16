import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindOwnedChat = vi.hoisted(() => vi.fn());

vi.mock("@/lib/chat/find-owned-chat", () => ({
  findOwnedChat: mockFindOwnedChat,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User" },
    session: { id: "session-1" },
  }),
}));

vi.mock("inngest/react", () => ({
  getClientSubscriptionToken: vi.fn().mockResolvedValue("mock-chat-token"),
}));

import { getChatRealtimeToken } from "@/actions/chats/chat-realtime-token";

describe("Chat Realtime Token Action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getChatRealtimeToken", () => {
    it("returns NOT_FOUND when user is unauthorized or chat does not belong to user", async () => {
      mockFindOwnedChat.mockResolvedValueOnce(null);

      const res = await getChatRealtimeToken("chat-123");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "NOT_FOUND",
          message: "Chat not found or access denied",
        }),
      });
    });

    it("returns subscription token when chat is owned by user", async () => {
      mockFindOwnedChat.mockResolvedValueOnce({ id: "chat-123" });

      const token = await getChatRealtimeToken("chat-123");
      expect(token).toEqual({
        ok: true,
        value: "mock-chat-token",
      });
    });
  });
});

