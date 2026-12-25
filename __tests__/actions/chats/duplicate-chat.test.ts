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

import { duplicateChat } from "@/actions/chats/duplicate-chat";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const MSG_1 = "22222222-2222-4222-8222-222222222222";
const MSG_2 = "33333333-3333-4333-8333-333333333333";

function setupTx(options: {
  sourceChat?: Record<string, unknown> | undefined;
  messages?: Array<Record<string, unknown>>;
}) {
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
          return {
            orderBy: vi.fn(() => Promise.resolve(options.messages ?? [])),
          };
        }),
      })),
    })),
  };

  mockTransaction.mockImplementation(
    async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  );
}

describe("duplicateChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("returns INVALID_INPUT for malformed chatId", async () => {
    const res = await duplicateChat({ chatId: "bad" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
  });

  it("returns NOT_FOUND when access is denied", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    const res = await duplicateChat({ chatId: CHAT_ID });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("returns NOT_FOUND when source chat does not exist", async () => {
    setupTx({ sourceChat: undefined });
    const res = await duplicateChat({ chatId: CHAT_ID });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("rejects workflow chats", async () => {
    setupTx({
      sourceChat: { id: CHAT_ID, title: "WF", workflowId: "wf-1" },
    });
    const res = await duplicateChat({ chatId: CHAT_ID });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
  });

  it("duplicates full chat preserving valid currentLeafId and clearing fork lineage", async () => {
    setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Original",
        workflowId: null,
        currentLeafId: MSG_1,
      },
      messages: [
        { id: MSG_1, parentId: null, role: "user", content: "hi" },
        { id: MSG_2, parentId: MSG_1, role: "assistant", content: "hello" },
      ],
    });
    const copy = { id: "copy-id", title: "Original (Copy)" };
    mockCloneChatWithMessages.mockResolvedValue(copy);

    const res = await duplicateChat({ chatId: CHAT_ID });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual(copy);
    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        currentLeafSourceId: MSG_1,
        title: "Original (Copy)",
        forkedFromChatId: null,
        forkedFromMessageId: null,
        forkGroupId: null,
      }),
    );
    expect(mockLoggerInfo).toHaveBeenCalled();
  });

  it("falls back to last message ID when currentLeafId is dangling", async () => {
    setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Original",
        workflowId: null,
        currentLeafId: "dangling",
      },
      messages: [
        { id: MSG_1, parentId: null, role: "user", content: "hi" },
        { id: MSG_2, parentId: MSG_1, role: "assistant", content: "hello" },
      ],
    });
    mockCloneChatWithMessages.mockResolvedValue({
      id: "copy-id",
      title: "Custom",
    });

    const res = await duplicateChat({ chatId: CHAT_ID, title: "Custom" });
    expect(res.ok).toBe(true);
    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        currentLeafSourceId: MSG_2,
        title: "Custom",
      }),
    );
  });

  it("handles empty chats with null currentLeafId", async () => {
    setupTx({
      sourceChat: {
        id: CHAT_ID,
        title: "Empty",
        workflowId: null,
        currentLeafId: null,
      },
      messages: [],
    });
    mockCloneChatWithMessages.mockResolvedValue({
      id: "copy-id",
      title: "Empty (Copy)",
    });

    const res = await duplicateChat({ chatId: CHAT_ID });
    expect(res.ok).toBe(true);
    expect(mockCloneChatWithMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        currentLeafSourceId: null,
        sourceMessages: [],
      }),
    );
  });
});
