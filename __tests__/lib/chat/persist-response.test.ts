import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  persistAssistantResponse,
  saveOrUpdateAssistantResponse,
  updateAssistantResponse,
} from "@/lib/chat/persist-response";

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  c.select = vi.fn().mockImplementation(() => c);
  c.from = vi.fn().mockImplementation(() => c);
  c.insert = vi.fn().mockImplementation(() => c);
  c.values = vi.fn().mockImplementation(() => c);
  c.update = vi.fn().mockImplementation(() => c);
  c.set = vi.fn().mockImplementation(() => c);
  c.where = vi.fn().mockImplementation(() => c);
  c.limit = vi.fn().mockResolvedValue([]);
  c.onConflictDoNothing = vi.fn().mockImplementation(() => c);
  c.onConflictDoUpdate = vi.fn().mockImplementation(() => c);
  c.returning = vi.fn().mockResolvedValue([{ id: "msg-1" }]);
  c.transaction = vi.fn(async (fn: (tx: typeof c) => Promise<unknown>) => fn(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));


describe("persistAssistantResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let limitCall = 0;
    chainable.select.mockImplementation(() => chainable);
    chainable.from.mockImplementation(() => chainable);
    chainable.insert.mockImplementation(() => chainable);
    chainable.values.mockImplementation(() => chainable);
    chainable.update.mockImplementation(() => chainable);
    chainable.set.mockImplementation(() => chainable);
    chainable.where.mockImplementation(() => chainable);
    chainable.limit.mockImplementation(() => {
      limitCall++;
      // Call 1: parent check -> parent exists by default
      if (limitCall % 2 === 1) return Promise.resolve([{ id: "msg-0" }]);
      // Call 2: partial reply check -> none by default
      return Promise.resolve([]);
    });
    chainable.onConflictDoNothing.mockImplementation(() => chainable);
    chainable.returning.mockResolvedValue([{ id: "msg-1" }]);
  });

  it("inserts message and updates chat leaf", async () => {
    await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      content: "Hello AI",
      parentId: "msg-0",
      metadata: null,
    });

    expect(chainable.transaction).toHaveBeenCalledOnce();
    expect(chainable.insert).toHaveBeenCalledOnce();
    expect(chainable.values).toHaveBeenCalledWith({
      id: "msg-1",
      chatId: "chat-1",
      role: "assistant",
      content: "Hello AI",
      parentId: "msg-0",
      metadata: null,
    });

    expect(chainable.update).toHaveBeenCalledOnce();
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        currentLeafId: "msg-1",
      }),
    );
  });

  it("inserts message with null parentId when parentId is undefined", async () => {
    await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-2",
      content: "First message",
      parentId: undefined,
      metadata: "{}",
    });

    expect(chainable.values).toHaveBeenCalledWith({
      id: "msg-2",
      chatId: "chat-1",
      role: "assistant",
      content: "First message",
      parentId: null,
      metadata: "{}",
    });
  });

  it("safely ignores duplicate inserts via onConflictDoNothing", async () => {
    chainable.insert.mockClear();
    chainable.update.mockClear();
    
    // Simulate duplicate where onConflictDoNothing returns empty
    chainable.returning.mockResolvedValueOnce([]); 

    await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      content: "Hello AI",
      parentId: "msg-0",
      metadata: null,
    });

    expect(chainable.onConflictDoNothing).toHaveBeenCalled();
    // Since returning is [], the update chat block should NOT be called
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("skips insertion when the client already persisted a partial reply for the parent", async () => {
    chainable.insert.mockClear();
    chainable.update.mockClear();
    // 1st limit: parent exists; 2nd limit: sibling assistant row already exists (user pressed Stop).
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([{ id: "msg-partial" }]);

    await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-new",
      content: "Full streamed answer",
      parentId: "msg-0",
      metadata: null,
    });

    expect(chainable.limit).toHaveBeenCalledTimes(2);
    // The early return must skip both the insert and the chat leaf update.
    expect(chainable.insert).not.toHaveBeenCalled();
    expect(chainable.values).not.toHaveBeenCalled();
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("does not query for an existing reply when parentId is undefined", async () => {
    chainable.limit.mockClear();
    chainable.insert.mockClear();

    await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-3",
      content: "First message",
      parentId: undefined,
      metadata: null,
    });

    // The `if (parentId)` guard skips the lookup entirely for a root message.
    expect(chainable.limit).not.toHaveBeenCalled();
    expect(chainable.transaction).toHaveBeenCalledOnce();
    expect(chainable.insert).toHaveBeenCalledOnce();
  });

  it("returns true when assistant response is successfully inserted and chat updated", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([{ id: "msg-1" }]);

    const result = await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      content: "Hello",
      parentId: "msg-0",
      metadata: null,
      userId: "user-1",
      attachmentIds: ["att-1"],
    });

    expect(result).toBe(true);
    expect(chainable.update).toHaveBeenCalledTimes(2);
  });

  it("returns false and does not insert when parent message does not exist in DB", async () => {
    chainable.limit.mockResolvedValueOnce([]); // parent does not exist

    const result = await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      content: "Hello",
      parentId: "deleted-parent",
      metadata: null,
    });

    expect(result).toBe(false);
    expect(chainable.insert).not.toHaveBeenCalled();
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("returns false and links staged attachments to existing partial reply on stop race", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([{ id: "msg-partial" }]);

    const result = await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-new",
      content: "Full answer",
      parentId: "msg-0",
      metadata: null,
      userId: "user-1",
      attachmentIds: ["att-1"],
    });

    expect(result).toBe(false);
    expect(chainable.insert).not.toHaveBeenCalled();
    expect(chainable.update).toHaveBeenCalledOnce();
    expect(chainable.set).toHaveBeenCalledWith({ messageId: "msg-partial" });
  });

  it("returns false when insert is skipped due to conflict (!inserted)", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([]);

    const result = await persistAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-duplicate",
      content: "Duplicate",
      parentId: "msg-0",
      metadata: null,
    });

    expect(result).toBe(false);
  });

  it("returns false without throwing when foreign key violation (23503) occurs on delete", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    const fkViolation = new Error(
      'insert violates foreign key constraint "message_chat_id_chat_id_fk"',
    );
    (fkViolation as any).code = "23503";
    chainable.returning.mockRejectedValueOnce(fkViolation);

    const result = await persistAssistantResponse({
      chatId: "chat-deleted",
      assistantMessageId: "msg-1",
      content: "Hello",
      parentId: "msg-0",
      metadata: null,
    });

    expect(result).toBe(false);
  });

  it("handles foreign key violation when code is on error.cause", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    const fkViolation = new Error("wrapped db error");
    (fkViolation as any).cause = { code: "23503" };
    chainable.returning.mockRejectedValueOnce(fkViolation);

    const result = await persistAssistantResponse({
      chatId: "chat-deleted",
      assistantMessageId: "msg-1",
      content: "Hello",
      parentId: "msg-0",
      metadata: null,
    });

    expect(result).toBe(false);
  });

  it("handles error object with no message property", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    chainable.returning.mockRejectedValueOnce({ code: "23503" });

    const result = await persistAssistantResponse({
      chatId: "chat-deleted",
      assistantMessageId: "msg-1",
      content: "Hello",
      parentId: "msg-0",
      metadata: null,
    });

    expect(result).toBe(false);
  });

  it("re-throws unexpected database errors", async () => {
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
    const dbErr = new Error("Connection terminated unexpectedly");
    (dbErr as any).code = "08006";
    chainable.returning.mockRejectedValueOnce(dbErr);

    await expect(
      persistAssistantResponse({
        chatId: "chat-1",
        assistantMessageId: "msg-1",
        content: "Hello",
        parentId: "msg-0",
        metadata: null,
      }),
    ).rejects.toThrow("Connection terminated unexpectedly");
  });
});

describe("updateAssistantResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.update.mockImplementation(() => chainable);
    chainable.set.mockImplementation(() => chainable);
    chainable.where.mockImplementation(() => chainable);
    chainable.returning.mockResolvedValue([{ id: "msg-1" }]);
  });

  it("updates content, metadata, and updatedAt and returns true when row exists", async () => {
    const result = await updateAssistantResponse({
      messageId: "msg-1",
      chatId: "chat-1",
      content: "Resumed content",
      metadata: '{"pendingApprovals":[]}',
    });

    expect(result).toBe(true);
    expect(chainable.update).toHaveBeenCalledOnce();
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "Resumed content",
        metadata: '{"pendingApprovals":[]}',
        updatedAt: expect.any(Date),
      }),
    );
  });

  it("returns false when no matching assistant message row is found", async () => {
    chainable.returning.mockResolvedValueOnce([]);

    const result = await updateAssistantResponse({
      messageId: "missing",
      chatId: "chat-1",
      content: "Resumed content",
      metadata: null,
    });

    expect(result).toBe(false);
  });
});

describe("saveOrUpdateAssistantResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.update.mockImplementation(() => chainable);
    chainable.set.mockImplementation(() => chainable);
    chainable.where.mockImplementation(() => chainable);
    chainable.returning.mockResolvedValue([{ id: "msg-1" }]);
    chainable.limit
      .mockResolvedValueOnce([{ id: "msg-0" }])
      .mockResolvedValueOnce([]);
  });

  it("updates existing row when isUpdate is true", async () => {
    const res = await saveOrUpdateAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      parentId: "msg-0",
      content: "Updated",
      metadata: null,
      isUpdate: true,
      userId: "user-1",
      attachmentIds: ["att-1"],
    });
    expect(res).toBe(true);
    expect(chainable.update).toHaveBeenCalledTimes(2);
  });

  it("persists new row when isUpdate is false or omitted", async () => {
    const res = await saveOrUpdateAssistantResponse({
      chatId: "chat-1",
      assistantMessageId: "msg-1",
      parentId: "msg-0",
      content: "Created",
      metadata: null,
    });
    expect(res).toBe(true);
    expect(chainable.insert).toHaveBeenCalledOnce();
  });
});


