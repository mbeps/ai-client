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

const mockRequireAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "where",
    "limit",
    "for",
    "insert",
    "values",
    "onConflictDoUpdate",
    "returning",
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

import { beforeEach, describe, expect, it, vi } from "vitest";
import { persistMessage } from "@/actions/chats/persist-message";

const CHAT_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const MSG_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d481";

describe("persistMessage - Conflict & Model Preservation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("does not overwrite existing non-empty model when incoming metadata has empty model", async () => {
    // 1. Existing message check inside tx (.for("update")) - message already exists with model 'gpt-4o'
    chainable.for.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        metadata: JSON.stringify({
          model: "gpt-4o",
          reasoning: "previous thought",
          toolCalls: [{ toolCallId: "tc-1", toolName: "search", serverName: "mcp-server" }],
        }),
      },
    ]);
    // 3. Insert returning
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "partial content",
        metadata: JSON.stringify({
          model: "gpt-4o",
          reasoning: "new thought",
        }),
      },
    ]);

    const incomingMetadata = JSON.stringify({
      model: "", // empty model from rejoined stop
      reasoning: "new thought",
      stopped: true,
    });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "partial content",
      parentId: null,
      metadata: incomingMetadata,
    });

    // Verify existingRows acquired a row lock via .for("update")
    expect(chainable.for).toHaveBeenCalledWith("update");
    // Verify onConflictDoUpdate set does not set model to ""
    expect(chainable.onConflictDoUpdate).toHaveBeenCalled();
    const updateArgs = chainable.onConflictDoUpdate.mock.calls[0][0];
    const updatedMeta = JSON.parse(updateArgs.set.metadata);
    expect(updatedMeta.model).toBe("gpt-4o");
  });

  it("allows empty content for assistant messages when stopped during tool calling", async () => {
    chainable.for.mockResolvedValueOnce([]); // no existing message
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "",
        metadata: JSON.stringify({ stopped: true }),
      },
    ]);

    const result = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "",
      parentId: null,
      metadata: JSON.stringify({ stopped: true }),
    });

    expect(result).toBeDefined();
  });
});

describe("persistMessage - metadata merge branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
  });

  function stubDb(returningRow: Record<string, unknown>) {
    chainable.for.mockResolvedValueOnce([]);
    chainable.returning.mockResolvedValueOnce([returningRow]);
  }

  it("keeps incoming metadata when no existing message (existing null)", async () => {
    stubDb({ id: MSG_UUID });
    const metadata = JSON.stringify({ model: "m1" });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata }),
    );
  });

  it("returns null metadata when both existing and incoming are null", async () => {
    stubDb({ id: MSG_UUID });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: null,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: null }),
    );
  });

  it("keeps existing metadata when incoming is null", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: MSG_UUID, metadata: JSON.stringify({ model: "old" }) },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: null,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: JSON.stringify({ model: "old" }) }),
    );
  });

  it("returns incoming metadata raw when existing metadata is not valid JSON", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: MSG_UUID, metadata: "not-json{{" },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);
    const incoming = JSON.stringify({ model: "new" });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: incoming,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: incoming }),
    );
  });

  it("preserves existing model when incoming model is falsy", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: MSG_UUID, metadata: JSON.stringify({ model: "gpt-4o" }) },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({ model: "" }),
    });

    const saved = JSON.parse(
      (chainable.values.mock.calls[0][0] as { metadata: string }).metadata,
    );
    expect(saved.model).toBe("gpt-4o");
  });

  it("does not overwrite incoming model when it is present", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: MSG_UUID, metadata: JSON.stringify({ model: "old" }) },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({ model: "new" }),
    });

    const saved = JSON.parse(
      (chainable.values.mock.calls[0][0] as { metadata: string }).metadata,
    );
    expect(saved.model).toBe("new");
  });
});

describe("persistMessage - preserveServerNames", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
  });

  function stubDb(existingMeta: unknown, incomingMeta: unknown) {
    chainable.for.mockResolvedValueOnce([
      { id: MSG_UUID, metadata: JSON.stringify(existingMeta) },
    ]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);
    return incomingMeta;
  }

  function savedMetadata(): Record<string, unknown> {
    return JSON.parse(
      (chainable.values.mock.calls[0][0] as { metadata: string }).metadata,
    );
  }

  it("copies serverName from existing toolCalls into incoming items missing it", async () => {
    stubDb(
      {
        toolCalls: [
          { toolCallId: "tc-1", serverName: "srv-a" },
          { toolCallId: "tc-2", serverName: "srv-b" },
        ],
        toolResults: [{ toolCallId: "tc-1", serverName: "srv-a" }],
      },
      {
        toolCalls: [
          { toolCallId: "tc-1" },
          { toolCallId: "tc-2", serverName: "kept" },
          { toolCallId: "tc-3" },
          "not-an-object",
          { toolCallId: 42 },
        ],
        toolResults: [{ toolCallId: "tc-1" }],
      },
    );

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({
        toolCalls: [
          { toolCallId: "tc-1" },
          { toolCallId: "tc-2", serverName: "kept" },
          { toolCallId: "tc-3" },
          "not-an-object",
          { toolCallId: 42 },
        ],
        toolResults: [{ toolCallId: "tc-1" }],
      }),
    });

    const saved = savedMetadata();
    expect(saved.toolCalls).toEqual([
      { toolCallId: "tc-1", serverName: "srv-a" },
      { toolCallId: "tc-2", serverName: "kept" },
      { toolCallId: "tc-3" },
      "not-an-object",
      { toolCallId: 42 },
    ]);
    expect(saved.toolResults).toEqual([
      { toolCallId: "tc-1", serverName: "srv-a" },
    ]);
  });

  it("skips serverName copy when existing item has no serverName", async () => {
    stubDb(
      { toolCalls: [{ toolCallId: "tc-1" }] },
      { toolCalls: [{ toolCallId: "tc-1" }] },
    );

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({ toolCalls: [{ toolCallId: "tc-1" }] }),
    });

    expect(savedMetadata().toolCalls).toEqual([{ toolCallId: "tc-1" }]);
  });

  it("skips preserveServerNames when existing toolCalls is not an array", async () => {
    stubDb({ toolCalls: "nope" }, { toolCalls: [{ toolCallId: "tc-1" }] });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({ toolCalls: [{ toolCallId: "tc-1" }] }),
    });

    expect(savedMetadata().toolCalls).toEqual([{ toolCallId: "tc-1" }]);
  });

  it("skips preserveServerNames when incoming toolResults is not an array", async () => {
    stubDb(
      { toolResults: [{ toolCallId: "tc-1", serverName: "srv" }] },
      { toolResults: "nope" },
    );

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: JSON.stringify({ toolResults: "nope" }),
    });

    expect(savedMetadata().toolResults).toBe("nope");
  });

  it("handles null metadata on existing row without crashing", async () => {
    chainable.for.mockResolvedValueOnce([{ id: MSG_UUID, metadata: null }]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);
    const incoming = JSON.stringify({ model: "m" });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: incoming,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: incoming }),
    );
  });

  it("returns NOT_FOUND when chat does not exist or is not owned", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: null,
    });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("treats non-array existing rows as no existing message", async () => {
    chainable.for.mockResolvedValueOnce(undefined as unknown as never[]);
    chainable.returning.mockResolvedValueOnce([{ id: MSG_UUID }]);
    const incoming = JSON.stringify({ model: "m" });

    await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "hi",
      parentId: null,
      metadata: incoming,
    });

    expect(chainable.values).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: incoming }),
    );
  });
});

describe("persistMessage - Tree Integrity & Cross-Tenant Isolation (4.1.1)", () => {
  const PARENT_UUID = "f47ac10b-58cc-4372-a567-0e02b2c3d482";

  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockReturnValue(chainable);
    chainable.returning.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
  });

  it("rejects self-parent cycle (parentId === id) with INVALID_INPUT", async () => {
    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "user",
      content: "hello",
      parentId: MSG_UUID,
    });

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("rejects non-null parentId that does not exist in the target chat", async () => {
    // 2. Parent message existence check in chat -> missing
    chainable.where.mockResolvedValueOnce([]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "user",
      content: "hello",
      parentId: PARENT_UUID,
    });

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("persists message when non-null parentId exists in the target chat", async () => {
    // 2. Parent message existence check in chat -> found
    chainable.where.mockResolvedValueOnce([{ id: PARENT_UUID }]);
    // 3. Existing message in chat check -> none
    chainable.where.mockReturnValueOnce(chainable);
    chainable.for.mockResolvedValueOnce([]);
    // 4. Upsert returning
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "user",
        content: "reply",
        parentId: PARENT_UUID,
      },
    ]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "user",
      content: "reply",
      parentId: PARENT_UUID,
    });

    expect(res.ok).toBe(true);
    expect(chainable.insert).toHaveBeenCalledOnce();
    expect(chainable.update).toHaveBeenCalledOnce();
  });

  it("returns FORBIDDEN when conflict update yields 0 rows (cross-chat message ID collision)", async () => {
    // 1. Chat ownership check
    // 2. Existing message in chat check -> none
    chainable.for.mockResolvedValueOnce([]);
    // 3. Upsert returning -> empty due to setWhere chatId mismatch
    chainable.returning.mockResolvedValueOnce([]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "user",
      content: "hello",
      parentId: null,
    });

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "FORBIDDEN" }),
    });
    expect(chainable.onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        setWhere: expect.anything(),
      }),
    );
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT with combined issues when both chatId and msg are invalid", async () => {
    const res = await persistMessage("not-a-uuid", {
      id: "also-not-a-uuid",
      role: "user",
      content: "",
      parentId: null,
    });

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
        issues: expect.arrayContaining(["Invalid chat ID format"]),
      }),
    });
  });

  it("preserves longer content, longer reasoning, and unions toolCalls/toolResults on conflict", async () => {
    chainable.for.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        content: "Much longer server content already persisted",
        metadata: JSON.stringify({
          model: "gpt-4o",
          reasoning: "Longer server reasoning text",
          toolCalls: [
            { toolCallId: "tc-1", toolName: "search", args: { q: "1" }, serverName: "srv-1" },
            { toolCallId: "tc-2", toolName: "fetch", args: { u: "x" }, serverName: "srv-2" },
          ],
          toolResults: [
            { toolCallId: "tc-1", toolName: "search", result: "ok", serverName: "srv-1" },
          ],
        }),
      },
    ]);
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "Much longer server content already persisted",
        parentId: null,
        metadata: "{}",
      },
    ]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "Short",
      parentId: null,
      metadata: JSON.stringify({
        model: "",
        reasoning: "Short",
        toolCalls: [
          { toolCallId: "tc-1", toolName: "search", args: { q: "1" } },
          { toolCallId: "tc-3", toolName: "calc", args: { x: 2 } },
        ],
        toolResults: [
          { toolCallId: "tc-3", toolName: "calc", result: 4 },
        ],
      }),
    });

    expect(res.ok).toBe(true);
    const insertCall = chainable.values.mock.calls[0][0];
    expect(insertCall.content).toBe("Much longer server content already persisted");
    const savedMeta = JSON.parse(insertCall.metadata);
    expect(savedMeta.model).toBe("gpt-4o");
    expect(savedMeta.reasoning).toBe("Longer server reasoning text");
    expect(savedMeta.toolCalls).toHaveLength(3);
    expect(savedMeta.toolCalls.find((t: any) => t.toolCallId === "tc-1").serverName).toBe("srv-1");
    expect(savedMeta.toolResults).toHaveLength(2);
  });

  it("handles non-object existing tool items, preserved results when incoming lacks result, and missing incoming reasoning", async () => {
    chainable.for.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        content: "Existing",
        metadata: JSON.stringify({
          model: "gpt-4o",
          reasoning: "Existing thought",
          toolResults: [
            "invalid-item",
            { toolCallId: "tc-1", toolName: "search", result: "kept-result" },
            { toolCallId: "tc-2", toolName: "fetch", result: "old-result" },
          ],
        }),
      },
    ]);
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "Existing",
        parentId: null,
        metadata: "{}",
      },
    ]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "Existing",
      parentId: null,
      metadata: JSON.stringify({
        model: "gpt-4o",
        toolResults: [
          { toolCallId: "tc-1", toolName: "search" },
          { toolCallId: "tc-2", toolName: "fetch", result: "new-result" },
        ],
      }),
    });

    expect(res.ok).toBe(true);
    const savedMeta = JSON.parse(
      (chainable.values.mock.calls[0][0] as { metadata: string }).metadata,
    );
    expect(savedMeta.reasoning).toBe("Existing thought");
    expect(savedMeta.toolResults).toEqual([
      { toolCallId: "tc-1", toolName: "search", result: "kept-result" },
      { toolCallId: "tc-2", toolName: "fetch", result: "new-result" },
    ]);
  });

  it("clears pendingApprovals, preserves stoppedRunId, and keeps richer terminal results on stopped conflict", async () => {
    const existingCompleted = { toolCallId: "tc-sib", toolName: "echo", result: { ok: true } };
    const existingRicher = {
      toolCallId: "tc-del",
      toolName: "delegate_task",
      result: {
        interrupted: true,
        error: "Tool execution was interrupted",
        parts: [{ type: "text", text: "partial", state: "done" }],
      },
    };
    const existingMeta = {
      stopped: true,
      stoppedRunId: "run-server-123",
      pendingApprovals: [{ approvalId: "stale" }],
      toolResults: [existingCompleted, existingRicher],
    };
    const incomingMeta = {
      stopped: true,
      stoppedRunId: "run-client-fake",
      pendingApprovals: [{ approvalId: "incoming-stale" }],
      toolResults: [
        {
          toolCallId: "tc-sib",
          toolName: "echo",
          result: { interrupted: true, error: "Tool execution was interrupted" },
        },
        {
          toolCallId: "tc-del",
          toolName: "delegate_task",
          result: { interrupted: true, error: "Tool execution was interrupted" },
        },
      ],
    };

    chainable.for.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "partial",
        metadata: JSON.stringify(existingMeta),
      },
    ]);
    chainable.returning.mockResolvedValueOnce([
      {
        id: MSG_UUID,
        chatId: CHAT_UUID,
        role: "assistant",
        content: "partial",
        parentId: null,
        metadata: "{}",
      },
    ]);

    const res = await persistMessage(CHAT_UUID, {
      id: MSG_UUID,
      role: "assistant",
      content: "partial",
      parentId: null,
      metadata: JSON.stringify(incomingMeta),
    });

    expect(res.ok).toBe(true);
    const savedMeta = JSON.parse(
      (chainable.values.mock.calls[0][0] as { metadata: string }).metadata,
    );
    expect(savedMeta.stopped).toBe(true);
    expect(savedMeta.stoppedRunId).toBe("run-server-123");
    expect(savedMeta.pendingApprovals).toEqual([]);
    expect(savedMeta.toolResults).toEqual([existingCompleted, existingRicher]);
  });
});

