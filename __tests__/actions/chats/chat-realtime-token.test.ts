import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAccess = vi.hoisted(() => vi.fn());

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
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
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not Found" },
      });

      const res = await getChatRealtimeToken("chat-123");
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "NOT_FOUND",
          message: "Not Found",
        }),
      });
    });

    it("returns subscription token when chat is owned by user", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "owner", ownerId: "user-1" },
      });

      const token = await getChatRealtimeToken("chat-123");
      expect(token).toEqual({
        ok: true,
        value: "mock-chat-token",
      });
    });
  });
});

