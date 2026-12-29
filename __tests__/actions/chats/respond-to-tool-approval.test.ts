import { AppException } from "@/lib/error/app-exception";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireSession = vi.hoisted(() => vi.fn());
const mockRequireAccess = vi.hoisted(() => vi.fn());
const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockParentLimit = vi.hoisted(() => vi.fn());
const mockSelectFor = vi.hoisted(() => vi.fn(() => Promise.resolve([])));
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockTransaction = vi.hoisted(() => vi.fn());
const mockCanResolveRegistry = vi.hoisted(() => vi.fn());
const mockResolveRegistry = vi.hoisted(() => vi.fn());
const mockInngestSend = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/drizzle/db", () => {
  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: () => {
            const p = mockParentLimit();
            return Object.assign(p, {
              for: mockSelectFor,
            });
          },
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: mockUpdateWhere,
      })),
    })),
    transaction: mockTransaction,
  };
  mockTransaction.mockImplementation(
    async (fn: (tx: typeof dbMock) => Promise<unknown>) => fn(dbMock),
  );
  return { db: dbMock };
});

vi.mock("@/lib/chat/chat-approval-registry", () => ({
  chatApprovalRegistry: {
    canResolve: mockCanResolveRegistry,
    resolve: mockResolveRegistry,
  },
}));

vi.mock("@/lib/inngest/client", () => ({
  inngest: {
    send: mockInngestSend,
  },
}));

import { respondToToolApproval } from "@/actions/chats/respond-to-tool-approval";
import { ERROR_CODE } from "@/lib/error/error-code";

const VALID_MSG_ID = "00000000-0000-4000-8000-000000000001";
const VALID_CHAT_ID = "00000000-0000-4000-8000-000000000002";
const VALID_USER_MSG_ID = "00000000-0000-4000-8000-000000000003";

const SESSION = {
  user: {
    id: "user-1",
    name: "Test User",
    email: "test@example.com",
  },
};

function makeMetadata(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    parentUserMessageId: VALID_USER_MSG_ID,
    approvalRound: 1,
    pendingApprovals: [
      {
        approvalId: "app-1",
        toolCallId: "call-1",
        toolName: "create_skill",
        args: { name: "x" },
        signature: "sig-1",
      },
      {
        approvalId: "app-2",
        toolCallId: "call-2",
        toolName: "write_skill_file",
        args: { path: "SKILL.md" },
        signature: "sig-2",
      },
    ],
    ...overrides,
  });
}

describe("respondToToolApproval action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue(SESSION);
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockSelectFor.mockImplementation(() => mockSelectLimit());
    mockParentLimit.mockResolvedValue([{ authorUserId: "user-1" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
    mockInngestSend.mockResolvedValue({ ids: ["evt-1"] });
    mockCanResolveRegistry.mockReturnValue(false);
    mockResolveRegistry.mockReturnValue(false);
  });

  it("propagates UNAUTHORIZED when requireSession rejects", async () => {
    mockRequireSession.mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));
    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(res.ok).toBe(false);
  });

  it("returns INVALID_INPUT on malformed payload", async () => {
    const res = await respondToToolApproval({
      assistantMessageId: "not-a-uuid",
      decisions: [],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
  });

  it("returns NOT_FOUND when message does not exist or is not owned by user", async () => {
    mockSelectLimit.mockResolvedValueOnce([]);
    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });

  it("returns NOT_FOUND when target message is not an assistant message", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "user",
        metadata: null,
      },
    ]);
    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });

  it("returns ok({ success: true }) idempotently when pendingApprovals is empty", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata({ pendingApprovals: [] }),
      },
    ]);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });

    expect(res).toEqual({ ok: true, value: { success: true } });
    expect(mockResolveRegistry).not.toHaveBeenCalled();
    expect(mockInngestSend).not.toHaveBeenCalled();
  });

  it("rejects partial decisions with INVALID_INPUT", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata(),
      },
    ]);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      expect(res.error.message).toBe(
        "All pending tool calls must be answered together",
      );
    }
  });

  it("clears pendingApprovals in DB before resolving in-memory chatApprovalRegistry waiter", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata({ model: "gpt-4o" }),
      },
    ]);
    mockCanResolveRegistry.mockReturnValueOnce(true);
    mockResolveRegistry.mockReturnValueOnce(true);

    // Submitted in reverse order; action must order strictly by pendingApprovals
    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-2", approved: false },
        { approvalId: "app-1", approved: true },
      ],
    });

    expect(res).toEqual({ ok: true, value: { success: true } });
    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockSelectFor).toHaveBeenCalledWith("update");
    expect(mockUpdateWhere).toHaveBeenCalledOnce();
    expect(mockResolveRegistry).toHaveBeenCalledWith(VALID_MSG_ID, [
      { approvalId: "app-1", approved: true },
      { approvalId: "app-2", approved: false },
    ]);
    expect(mockUpdateWhere.mock.invocationCallOrder[0]).toBeLessThan(
      mockResolveRegistry.mock.invocationCallOrder[0],
    );
    expect(mockInngestSend).not.toHaveBeenCalled();
  });

  it("does not resolve the in-memory waiter if clearing pendingApprovals in DB fails", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata({ model: "gpt-4o" }),
      },
    ]);
    mockCanResolveRegistry.mockReturnValueOnce(true);
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB write failed"));

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-1", approved: true },
        { approvalId: "app-2", approved: false },
      ],
    });

    expect(res.ok).toBe(false);
    expect(mockResolveRegistry).not.toHaveBeenCalled();
    expect(mockInngestSend).not.toHaveBeenCalled();
  });

  it("dispatches chat/approval.respond to Inngest when no in-memory waiter exists", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata(),
      },
    ]);
    mockResolveRegistry.mockReturnValueOnce(false);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-2", approved: false },
        { approvalId: "app-1", approved: true },
      ],
    });

    expect(res).toEqual({ ok: true, value: { success: true } });
    expect(mockInngestSend).toHaveBeenCalledWith({
      id: `chat-approval-${VALID_MSG_ID}-1`,
      name: "chat/approval.respond",
      data: {
        chatId: VALID_CHAT_ID,
        chatOwnerId: "user-1",
        userId: "user-1",
        userName: "Test User",
        userEmail: "test@example.com",
        assistantMessageId: VALID_MSG_ID,
        userMessageId: VALID_USER_MSG_ID,
        decisions: [
          { approvalId: "app-1", approved: true },
          { approvalId: "app-2", approved: false },
        ],
      },
    });
  });

  it("handles null parentUserMessageId when dispatching chat/approval.respond", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata({ parentUserMessageId: undefined }),
      },
    ]);
    mockResolveRegistry.mockReturnValueOnce(false);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-1", approved: true },
        { approvalId: "app-2", approved: true },
      ],
    });

    expect(res).toEqual({ ok: true, value: { success: true } });
    expect(mockInngestSend).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userMessageId: undefined,
        }),
      }),
    );
  });

  it("returns access error when caller lacks use access on the chat", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata(),
      },
    ]);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Forbidden" },
    });

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
    }
  });

  it("returns FORBIDDEN when a collaborator tries to approve another user's tool call", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata(),
      },
    ]);
    mockParentLimit
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ authorUserId: "other-user" }]);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-1", approved: true },
        { approvalId: "app-2", approved: true },
      ],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
    }

    // Legacy message with null authorUserId falls back to chat ownerId
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: makeMetadata(),
      },
    ]);
    mockParentLimit
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ authorUserId: null }]);
    mockCanResolveRegistry.mockReturnValueOnce(false);
    const ownerRes = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [
        { approvalId: "app-1", approved: true },
        { approvalId: "app-2", approved: true },
      ],
    });
    expect(ownerRes.ok).toBe(true);
  });

  it("clears pendingApprovals and returns CONFLICT when subagent approval waiter is gone", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      {
        messageId: VALID_MSG_ID,
        chatId: VALID_CHAT_ID,
        role: "assistant",
        metadata: JSON.stringify({
          parentUserMessageId: VALID_USER_MSG_ID,
          approvalRound: 1,
          pendingApprovals: [
            {
              approvalId: "app-sub-1",
              toolCallId: "call-sub-1",
              toolName: "create_skill",
              subagentId: "sub-1",
              subagentName: "Researcher",
              args: { name: "x" },
              signature: "sig-sub-1",
            },
          ],
        }),
      },
    ]);
    mockCanResolveRegistry.mockReturnValueOnce(false);

    const res = await respondToToolApproval({
      assistantMessageId: VALID_MSG_ID,
      decisions: [{ approvalId: "app-sub-1", approved: true }],
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.CONFLICT);
    }
    expect(mockUpdateWhere).toHaveBeenCalledOnce();
    expect(mockInngestSend).not.toHaveBeenCalled();
  });
});
