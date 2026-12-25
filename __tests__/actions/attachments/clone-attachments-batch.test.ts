vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "innerJoin", "leftJoin", "where", "orderBy", "for", "insert", "values", "returning", "transaction"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-1" },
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

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloneAttachmentsBatch } from "@/actions/attachments/clone-attachments-batch";

describe("cloneAttachmentsBatch action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.innerJoin.mockReturnValue(chainable);
    chainable.leftJoin.mockReturnValue(chainable);
    chainable.orderBy.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(chainable));
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("returns early when given an empty input array", async () => {
    const result = await cloneAttachmentsBatch([], "msg-1");
    expect(result).toEqual({ ok: true, value: [] });
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("throws error when source attachments do not exist or count mismatch", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.for.mockResolvedValueOnce([]); // sources length 0 vs 1

    const res = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "NOT_FOUND",
        message: "One or more source attachments not found",
      }),
    });
  });

  it("throws Forbidden error when source attachment owner does not match session user", async () => {
    chainable.where.mockReturnValueOnce(chainable);
    chainable.for.mockResolvedValueOnce([
      {
        key: "file.txt",
        name: "file.txt",
        mimeType: "text/plain",
        size: 100,
        extractedText: "hello",
        ownerId: "other-user",
      },
    ]);

    const res = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "FORBIDDEN",
        message: "Forbidden",
      }),
    });
  });

  it("throws error when target message is not found", async () => {
    chainable.where.mockReturnValueOnce(chainable).mockReturnValueOnce(chainable);
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "file.txt",
          name: "file.txt",
          mimeType: "text/plain",
          size: 100,
          extractedText: "hello",
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([]); // target message not found

    const res = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "NOT_FOUND",
        message: "Target message not found",
      }),
    });
  });

  it("throws Forbidden error when target chat owner does not match session user", async () => {
    chainable.where.mockReturnValueOnce(chainable).mockReturnValueOnce(chainable);
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "file.txt",
          name: "file.txt",
          mimeType: "text/plain",
          size: 100,
          extractedText: "hello",
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-other" }]);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const res = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "FORBIDDEN",
        message: "Forbidden",
      }),
    });
  });

  it("successfully clones attachments and returns new records", async () => {
    const clonedRow = {
      id: "new-att-1",
      key: "file.txt",
      name: "file.txt",
      mimeType: "text/plain",
      size: 100,
      extractedText: "hello",
    };

    chainable.where
      .mockReturnValueOnce(chainable)
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([]);
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "file.txt",
          name: "file.txt",
          mimeType: "text/plain",
          size: 100,
          extractedText: "hello",
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-1" }]);

    chainable.returning.mockResolvedValueOnce([clonedRow]);

    const result = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(result).toEqual({ ok: true, value: [{ ...clonedRow, sourceId: "att-1" }] });
    expect(chainable.insert).toHaveBeenCalled();
    expect(chainable.for).toHaveBeenCalledWith("update");
  });

  it("returns INVALID_INPUT when sourceAttachmentIds or targetMessageId fail schema validation or exceed max attachments", async () => {
    const resInvalid = await cloneAttachmentsBatch([""], "msg-1");
    expect(resInvalid).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });

    const resTooMany = await cloneAttachmentsBatch(
      ["a1", "a2", "a3", "a4", "a5", "a6"],
      "msg-1",
    );
    expect(resTooMany).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
        message: "Maximum 5 attachments allowed per message",
      }),
    });
  });

  it("deduplicates duplicate sourceAttachmentIds before querying and inserting", async () => {
    const clonedRow = {
      id: "new-att-1",
      key: "file.txt",
      name: "file.txt",
      mimeType: "text/plain",
      size: 100,
      extractedText: "hello",
    };

    chainable.where
      .mockReturnValueOnce(chainable)
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([]);
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "file.txt",
          name: "file.txt",
          mimeType: "text/plain",
          size: 100,
          extractedText: "hello",
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-1" }]);
    chainable.returning.mockResolvedValueOnce([clonedRow]);

    const result = await cloneAttachmentsBatch(["att-1", "att-1"], "msg-1");
    expect(result.ok).toBe(true);
    expect(chainable.values).toHaveBeenCalledWith([
      expect.objectContaining({ key: "file.txt" }),
    ]);
  });

  it("enforces MAX_ATTACHMENTS_PER_MESSAGE and MAX_IMAGES_PER_MESSAGE against existing target attachments", async () => {
    chainable.where
      .mockReturnValueOnce(chainable)
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce(
        Array.from({ length: 5 }, () => ({ mimeType: "text/plain" })),
      );
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "file.txt",
          name: "file.txt",
          mimeType: "text/plain",
          size: 100,
          extractedText: null,
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-1" }]);

    const resTotal = await cloneAttachmentsBatch(["att-1"], "msg-1");
    expect(resTotal).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
        message: "Maximum 5 attachments allowed per message",
      }),
    });

    chainable.where
      .mockReturnValueOnce(chainable)
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce(
        Array.from({ length: 3 }, () => ({ mimeType: "image/png" })),
      );
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-img",
          key: "img.png",
          name: "img.png",
          mimeType: "image/png",
          size: 100,
          extractedText: null,
          ownerId: "user-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-1" }]);

    const resImages = await cloneAttachmentsBatch(["att-img"], "msg-1");
    expect(resImages).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
        message: "Maximum 3 images allowed per message",
      }),
    });
  });

  it("allows cloning source attachments from a readable shared chat (caching per chat) and rejects unreadable ones", async () => {
    chainable.for
      .mockResolvedValueOnce([
        {
          id: "att-1",
          key: "a.txt",
          name: "a.txt",
          mimeType: "text/plain",
          size: 10,
          extractedText: "a",
          ownerId: "owner-1",
          chatId: "shared-chat-1",
        },
        {
          id: "att-2",
          key: "b.txt",
          name: "b.txt",
          mimeType: "text/plain",
          size: 20,
          extractedText: "b",
          ownerId: "owner-1",
          chatId: "shared-chat-1",
        },
      ])
      .mockResolvedValueOnce([{ chatId: "shared-chat-1" }]);
    chainable.where
      .mockReturnValueOnce(chainable)
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([
      { id: "new-1" },
      { id: "new-2" },
    ]);

    const okRes = await cloneAttachmentsBatch(["att-1", "att-2"], "msg-1");
    expect(okRes.ok).toBe(true);
    expect(mockRequireAccess).toHaveBeenCalledWith(
      "user-1",
      "chat",
      "shared-chat-1",
      "read",
    );
    expect(mockRequireAccess).toHaveBeenCalledWith(
      "user-1",
      "chat",
      "shared-chat-1",
      "use",
    );

    // Unreadable shared chat source
    chainable.for.mockResolvedValueOnce([
      {
        id: "att-3",
        key: "c.txt",
        name: "c.txt",
        mimeType: "text/plain",
        size: 10,
        extractedText: null,
        ownerId: "owner-2",
        chatId: "private-chat",
      },
    ]);
    chainable.where.mockReturnValueOnce(chainable);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const deniedRes = await cloneAttachmentsBatch(["att-3"], "msg-1");
    expect(deniedRes).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "FORBIDDEN",
        message: "Forbidden",
      }),
    });
  });
});
