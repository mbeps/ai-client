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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const mockRequireAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "innerJoin",
    "where",
    "update",
    "set",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateMessageMetadata } from "@/actions/chats/update-message-metadata";
import {
  MAX_MESSAGE_METADATA_LENGTH,
  persistMessageSchema,
} from "@/schemas/chat/chat";

const MESSAGE_ID = "22222222-2222-4222-8222-222222222222";

describe("updateMessageMetadata action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.innerJoin.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("successfully updates metadata without triggering revalidatePath when owned by user", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        messageId: MESSAGE_ID,
        chatId: "chat-1",
      },
    ]);
    chainable.where.mockResolvedValue(undefined);

    await updateMessageMetadata(MESSAGE_ID, JSON.stringify({ foo: "bar" }));

    expect(chainable.update).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("successfully updates metadata to null without revalidating paths", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        messageId: MESSAGE_ID,
        chatId: "chat-1",
      },
    ]);
    chainable.where.mockResolvedValue(undefined);

    await updateMessageMetadata(MESSAGE_ID, null);

    expect(chainable.update).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND if message does not exist", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await updateMessageMetadata(MESSAGE_ID, '{"foo":"bar"}');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("NOT_FOUND");
    }
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns FORBIDDEN if caller lacks update access on the chat", async () => {
    chainable.where.mockResolvedValueOnce([
      { messageId: MESSAGE_ID, chatId: "chat-1" },
    ]);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });

    const res = await updateMessageMetadata(MESSAGE_ID, '{"foo":"bar"}');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("FORBIDDEN");
    }
  });

  it("rejects invalid message IDs", async () => {
    const emptyRes = await updateMessageMetadata("", "{}");
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.error.code).toBe("INVALID_INPUT");
    }

    const longRes = await updateMessageMetadata("a".repeat(129), "{}");
    expect(longRes.ok).toBe(false);
    if (!longRes.ok) {
      expect(longRes.error.code).toBe("INVALID_INPUT");
    }
  });

  it("accepts 100 KB metadata and rejects metadata exceeding MAX_MESSAGE_METADATA_LENGTH (1 MB)", async () => {
    expect(MAX_MESSAGE_METADATA_LENGTH).toBe(1_000_000);

    chainable.where.mockResolvedValueOnce([
      { messageId: MESSAGE_ID, chatId: "chat-1" },
    ]);
    chainable.where.mockResolvedValue(undefined);

    const okRes = await updateMessageMetadata(MESSAGE_ID, "a".repeat(100_000));
    expect(okRes.ok).toBe(true);

    const tooLargeRes = await updateMessageMetadata(
      MESSAGE_ID,
      "a".repeat(MAX_MESSAGE_METADATA_LENGTH + 1),
    );
    expect(tooLargeRes.ok).toBe(false);
    if (!tooLargeRes.ok) {
      expect(tooLargeRes.error.code).toBe("INVALID_INPUT");
    }
  });

  it("enforces MAX_MESSAGE_METADATA_LENGTH on persistMessageSchema", () => {
    const valid = persistMessageSchema.safeParse({
      id: MESSAGE_ID,
      role: "assistant",
      content: "hello",
      parentId: null,
      metadata: "a".repeat(100_000),
    });
    expect(valid.success).toBe(true);

    const tooLarge = persistMessageSchema.safeParse({
      id: MESSAGE_ID,
      role: "assistant",
      content: "hello",
      parentId: null,
      metadata: "a".repeat(MAX_MESSAGE_METADATA_LENGTH + 1),
    });
    expect(tooLarge.success).toBe(false);
  });
});
