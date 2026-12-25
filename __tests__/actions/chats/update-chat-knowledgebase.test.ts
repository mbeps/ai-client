vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["update", "set", "where", "returning"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "user", ownerId: "owner-1" },
  }),
);
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateChatKnowledgebase } from "@/actions/chats/update-chat-knowledgebase";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const KB_ID = "22222222-2222-4222-8222-222222222222";

describe("updateChatKnowledgebase action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "user", ownerId: "owner-1" },
    });
  });

  it("successfully updates knowledgebase when user holds use access on shared or owned KB", async () => {
    chainable.returning.mockResolvedValueOnce([{ id: CHAT_ID }]);

    const res = await updateChatKnowledgebase({
      chatId: CHAT_ID,
      knowledgebaseId: KB_ID,
    });
    expect(res).toEqual({ ok: true, value: undefined });
    expect(mockRequireAccess).toHaveBeenCalledWith(
      "user-1",
      "knowledgebase",
      KB_ID,
      "use",
    );
    expect(chainable.update).toHaveBeenCalled();
  });

  it("successfully sets knowledgebase to null without checking KB access", async () => {
    chainable.returning.mockResolvedValueOnce([{ id: CHAT_ID }]);

    const res = await updateChatKnowledgebase({
      chatId: CHAT_ID,
      knowledgebaseId: null,
    });
    expect(res).toEqual({ ok: true, value: undefined });
    expect(mockRequireAccess).not.toHaveBeenCalled();
    expect(chainable.update).toHaveBeenCalled();
  });

  it("returns access error when user lacks use access on knowledgebase", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const res = await updateChatKnowledgebase({
      chatId: CHAT_ID,
      knowledgebaseId: KB_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("NOT_FOUND");
    }
  });

  it("throws 'Not Found' when chat update does not return any row", async () => {
    chainable.returning.mockResolvedValueOnce([]);

    const res = await updateChatKnowledgebase({
      chatId: CHAT_ID,
      knowledgebaseId: KB_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("NOT_FOUND");
    }
  });

  it("throws validation error for invalid input", async () => {
    const res = await (updateChatKnowledgebase as any)({ chatId: "invalid-id" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });
});
