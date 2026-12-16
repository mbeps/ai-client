// ── env must be mocked before any module that reads it ──────────────────────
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
  for (const m of [
    "select",
    "selectDistinct",
    "from",
    "where",
    "limit",
    "delete",
    "update",
    "set",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.transaction = vi.fn(async (cb: (tx: typeof c) => Promise<unknown>) => cb(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const sweepMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: sweepMock,
}));

const abortStreamMock = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("@/lib/chat/abort-chat-stream", () => ({
  abortChatStream: abortStreamMock,
}));

const hasAbortMock = vi.hoisted(() => vi.fn().mockReturnValue(false));
vi.mock("@/lib/chat/chat-abort-registry", () => ({
  chatAbortRegistry: {
    has: hasAbortMock,
    abort: vi.fn().mockReturnValue(true),
    register: vi.fn(),
    delete: vi.fn(),
  },
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMessage } from "@/actions/chats/delete-message";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const MSG_ID_1 = "22222222-2222-4222-8222-222222222222";
const MSG_ID_2 = "33333333-3333-4333-8333-333333333333";
const MSG_ID_3 = "55555555-5555-4555-8555-555555555555";
const NEW_LEAF_ID = "44444444-4444-4444-8444-444444444444";

describe("deleteMessage action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.selectDistinct.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
    sweepMock.mockResolvedValue(undefined);
  });

  it("successfully deletes message, its subtree, attachments, and updates chat leaf", async () => {
    // 1. Chat ownership check (findOwnedChat -> .limit(1))
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    // 2. Fetch all messages in chat (includes NEW_LEAF_ID as remaining sibling)
    chainable.where.mockResolvedValueOnce([
      { id: MSG_ID_1, parentId: null },
      { id: MSG_ID_2, parentId: MSG_ID_1 },
      { id: MSG_ID_3, parentId: MSG_ID_1 },
      { id: NEW_LEAF_ID, parentId: null },
    ]);
    // 3. Fetch attachment keys
    chainable.where.mockResolvedValueOnce([
      { key: "attachments/user-1/file1.txt" },
    ]);
    // 4. Delete messages & update chat
    chainable.where.mockResolvedValue(undefined);

    const res = await deleteMessage(CHAT_ID, MSG_ID_1, NEW_LEAF_ID);
    expect(res.ok).toBe(true);

    expect(chainable.transaction).toHaveBeenCalledOnce();
    expect(chainable.delete).toHaveBeenCalled();
    expect(chainable.update).toHaveBeenCalled();
    expect(sweepMock).toHaveBeenCalledWith(["attachments/user-1/file1.txt"]);
  });

  it("returns NOT_FOUND if chat does not exist or user does not own it", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([]);

    const res = await deleteMessage(CHAT_ID, MSG_ID_1, null);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("NOT_FOUND");
    }
    expect(chainable.transaction).not.toHaveBeenCalled();
    expect(abortStreamMock).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT if IDs are invalid UUIDs", async () => {
    const res = await deleteMessage("not-uuid", MSG_ID_1, null);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("aborts active streams after ownership check and before db.transaction reads messages", async () => {
    const callOrder: string[] = [];
    hasAbortMock.mockReturnValueOnce(true);
    abortStreamMock.mockImplementationOnce(async () => {
      callOrder.push("abort");
      return true;
    });
    chainable.transaction.mockImplementationOnce(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => {
        callOrder.push("tx");
        return cb(chainable);
      },
    );

    // 1. Chat ownership check
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    // 2. Fetch all messages in chat (inside tx)
    chainable.where.mockResolvedValueOnce([
      { id: MSG_ID_1, parentId: null },
      { id: MSG_ID_2, parentId: MSG_ID_1 },
      { id: MSG_ID_3, parentId: MSG_ID_2 },
      { id: NEW_LEAF_ID, parentId: null },
    ]);
    // 3. Fetch attachment keys (inside tx)
    chainable.where.mockResolvedValueOnce([]);
    // 4. Delete & update (inside tx)
    chainable.where.mockResolvedValue(undefined);

    await deleteMessage(CHAT_ID, MSG_ID_1, NEW_LEAF_ID);

    expect(abortStreamMock).toHaveBeenCalledWith(CHAT_ID, "user-1");
    expect(callOrder).toEqual(["abort", "tx"]);
  });

  it("does not abort stream when no stream is active", async () => {
    hasAbortMock.mockReturnValueOnce(false);
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    chainable.where.mockResolvedValueOnce([
      { id: MSG_ID_1, parentId: null },
    ]);
    chainable.where.mockResolvedValueOnce([]);
    chainable.where.mockResolvedValue(undefined);

    await deleteMessage(CHAT_ID, MSG_ID_1, null);

    expect(abortStreamMock).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND when target messageId does not exist in chat", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    chainable.where.mockResolvedValueOnce([
      { id: NEW_LEAF_ID, parentId: null },
    ]);

    const res = await deleteMessage(CHAT_ID, MSG_ID_1, null);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
    expect(chainable.delete).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT when newLeafId is not in remainingIds", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    chainable.where.mockResolvedValueOnce([
      { id: MSG_ID_1, parentId: null },
      { id: MSG_ID_2, parentId: MSG_ID_1 },
    ]);

    const res = await deleteMessage(CHAT_ID, MSG_ID_1, MSG_ID_2);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.delete).not.toHaveBeenCalled();
  });

  it("handles cyclic parentId links safely with seen guard inside transaction", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.limit.mockResolvedValueOnce([{ id: CHAT_ID }]);
    chainable.where.mockResolvedValueOnce([
      { id: MSG_ID_1, parentId: MSG_ID_2 },
      { id: MSG_ID_2, parentId: MSG_ID_1 },
    ]);
    chainable.where.mockResolvedValueOnce([]);
    chainable.where.mockResolvedValue(undefined);

    const res = await deleteMessage(CHAT_ID, MSG_ID_1, null);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.transaction).toHaveBeenCalledOnce();
  });
});
