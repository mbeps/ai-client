import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const {
  mockRequireSession,
  mockRequireAccess,
  mockTransaction,
  mockCloneChatWithMessages,
  mockLoggerInfo,
} = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockRequireAccess: vi.fn(),
  mockTransaction: vi.fn(),
  mockCloneChatWithMessages: vi.fn(),
  mockLoggerInfo: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));
vi.mock("@/lib/chat/clone-chat-messages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/chat/clone-chat-messages")>();
  return {
    ...actual,
    cloneChatWithMessages: mockCloneChatWithMessages,
  };
});
vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => ({
    info: mockLoggerInfo,
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}));
vi.mock("@/drizzle/db", () => ({
  db: { transaction: mockTransaction },
}));

import { forkChat } from "@/actions/chats/fork-chat";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const MSG_1 = "22222222-2222-4222-8222-222222222222";
const MSG_2 = "33333333-3333-4333-8333-333333333333";
const MSG_OTHER = "44444444-4444-4444-8444-444444444444";

function setupTx(options: {
  sourceChat?: Record<string, unknown> | undefined;
  messages?: Array<Record<string, unknown>>;
}) {
  const updatedSets: unknown[] = [];
  let selectCall = 0;

  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          selectCall += 1;
          if (selectCall === 1) {
            return {
              for: vi.fn(() =>
                Promise.resolve(options.sourceChat ? [options.sourceChat] : []),
              ),
            };
          }
          return Promise.resolve(options.messages ?? []);
        }),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((vals: unknown) => {
        updatedSets.push(vals);
        return {
          where: vi.fn(() => Promise.resolve()),
        };
      }),
    })),
  };

  mockTransaction.mockImplementation(
    async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  );
  return { updatedSets };
}

describe("forkChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("returns INVALID_INPUT for malformed IDs", async () => {
    const res = await forkChat({ chatId: "bad", messageId: MSG_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
  });

  it("returns NOT_FOUND when access is denied", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("does not mutate source forkGroupId when a non-owner forks a shared chat", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "viewer", ownerId: "owner-1" },
    });
    const { updatedSets } = setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Shared",
        workflowId: null,
        forkGroupId: null,
      },
      messages: [{ id: MSG_1, parentId: null, role: "user", content: "hi" }],
    });
    mockCloneChatWithMessages.mockResolvedValue({
      id: "viewer-fork",
      title: "Shared (Fork)",
    });

    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_1 });
    expect(res.ok).toBe(true);
    expect(updatedSets).toHaveLength(0);
    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        forkGroupId: null,
      }),
    );
  });

  it("returns NOT_FOUND when source chat does not exist", async () => {
    setupTx({ sourceChat: undefined });
    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("rejects workflow chats", async () => {
    setupTx({
      sourceChat: { id: CHAT_ID, title: "WF", workflowId: "wf-1" },
    });
    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
  });

  it("returns NOT_FOUND when target message does not exist", async () => {
    setupTx({
      sourceChat: { id: CHAT_ID, title: "Chat", workflowId: null },
      messages: [],
    });
    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("creates forkGroupId when missing, stamps source chat, and clones ancestor chain", async () => {
    const { updatedSets } = setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Original",
        workflowId: null,
        forkGroupId: null,
      },
      messages: [
        { id: MSG_1, parentId: null, role: "user", content: "hi" },
        { id: MSG_2, parentId: MSG_1, role: "assistant", content: "hello" },
        { id: MSG_OTHER, parentId: MSG_1, role: "assistant", content: "alt" },
      ],
    });
    const cloned = { id: "new-fork", title: "Original (Fork)" };
    mockCloneChatWithMessages.mockResolvedValue(cloned);

    const res = await forkChat({ chatId: CHAT_ID, messageId: MSG_2 });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual(cloned);
    expect(updatedSets).toHaveLength(1);
    const stampedGroupId = (updatedSets[0] as { forkGroupId: string })
      .forkGroupId;
    expect(stampedGroupId).toBeTruthy();

    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        currentLeafSourceId: MSG_2,
        title: "Original (Fork)",
        forkedFromChatId: CHAT_ID,
        forkedFromMessageId: MSG_2,
        forkGroupId: stampedGroupId,
        sourceMessages: [
          expect.objectContaining({ id: MSG_1 }),
          expect.objectContaining({ id: MSG_2 }),
        ],
      }),
    );
    expect(mockLoggerInfo).toHaveBeenCalled();
  });

  it("reuses existing forkGroupId and respects custom title and guards cycles", async () => {
    const { updatedSets } = setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Original",
        workflowId: null,
        forkGroupId: "existing-group",
      },
      messages: [
        { id: MSG_1, parentId: MSG_2, role: "user", content: "a" },
        { id: MSG_2, parentId: MSG_1, role: "assistant", content: "b" },
      ],
    });
    mockCloneChatWithMessages.mockResolvedValue({
      id: "new-fork",
      title: "Custom",
    });

    const res = await forkChat({
      chatId: CHAT_ID,
      messageId: MSG_2,
      title: "Custom",
    });

    expect(res.ok).toBe(true);
    expect(updatedSets).toHaveLength(0);
    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Custom",
        forkGroupId: "existing-group",
      }),
    );
  });
});
