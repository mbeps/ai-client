import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const {
  mockRequireSession,
  mockRequireAccess,
  mockTransaction,
  mockSweepOrphanedAttachmentKeys,
} = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockRequireAccess: vi.fn(),
  mockTransaction: vi.fn(),
  mockSweepOrphanedAttachmentKeys: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    transaction: mockTransaction,
  },
}));

vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));

vi.mock("@/lib/factories/define-action", () => ({
  defineAction: (fn: unknown) => fn,
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

import { deleteChatFile } from "@/actions/chats/delete-chat-file";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";
const MESSAGE_ID = "22222222-2222-4222-8222-222222222222";
const ATTACHMENT_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "user-1";

function createMockTx(options: {
  messageRow?: { id: string; metadata: string | null; content: string } | null;
  messageRows?: Array<{ id: string; metadata: string | null; content: string }>;
  deletedAttachments?: Array<{ id: string; key: string; size: number }>;
}) {
  const rows =
    options.messageRows ?? (options.messageRow ? [options.messageRow] : []);
  const selectWhere = vi.fn().mockResolvedValue(rows);
  const selectFrom = vi.fn().mockReturnValue({ where: selectWhere });
  const select = vi.fn().mockReturnValue({ from: selectFrom });

  const deleteReturning = vi
    .fn()
    .mockResolvedValue(options.deletedAttachments ?? []);
  const deleteWhere = vi.fn().mockReturnValue({ returning: deleteReturning });
  const del = vi.fn().mockReturnValue({ where: deleteWhere });

  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
  const update = vi.fn().mockReturnValue({ set: updateSet });

  return {
    tx: { select, delete: del, update },
    spies: { select, del, deleteWhere, update, updateSet },
  };
}

describe("deleteChatFile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: USER_ID } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: USER_ID },
    });
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
  });

  it("rejects invalid input without attachmentId or url", async () => {
    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
  });

  it("returns NOT_FOUND when chat is not owned by user", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      attachmentId: ATTACHMENT_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });

  it("returns NOT_FOUND when target message does not exist in chat", async () => {
    const { tx } = createMockTx({ messageRow: null });
    mockTransaction.mockImplementation(async (cb) => cb(tx));

    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      attachmentId: ATTACHMENT_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });

  it("deletes attachment row, sweeps orphaned S3 key, and cleans matching metadata refs", async () => {
    const metadata = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "gen_pdf",
          result: { attachmentId: ATTACHMENT_ID, s3Persisted: true },
        },
      ],
    });
    const { tx, spies } = createMockTx({
      messageRow: { id: MESSAGE_ID, metadata, content: "Done" },
      deletedAttachments: [
        { id: ATTACHMENT_ID, key: "agent-outputs/u1/file.pdf", size: 2048 },
      ],
    });
    mockTransaction.mockImplementation(async (cb) => cb(tx));

    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      attachmentId: ATTACHMENT_ID,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.freedBytes).toBe(2048);
      expect(res.value.metadataChanged).toBe(true);
      expect(res.value.contentChanged).toBe(false);
    }
    expect(spies.del).toHaveBeenCalledTimes(1);
    expect(spies.updateSet).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "agent-outputs/u1/file.pdf",
    ]);
  });

  it("strips external asset URL from message content without touching attachment table", async () => {
    const { tx, spies } = createMockTx({
      messageRow: {
        id: MESSAGE_ID,
        metadata: null,
        content: "See [report.pdf](https://cdn.example.com/report.pdf?sig=1).",
      },
    });
    mockTransaction.mockImplementation(async (cb) => cb(tx));

    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      url: "https://cdn.example.com/report.pdf?sig=2",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.freedBytes).toBe(0);
      expect(res.value.contentChanged).toBe(true);
      expect(res.value.content).toBe("See report.pdf (deleted).");
    }
    expect(spies.del).not.toHaveBeenCalled();
    expect(spies.updateSet).toHaveBeenCalledWith({
      content: "See report.pdf (deleted).",
    });
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("strips duplicate external URLs across all messages in the chat", async () => {
    const secondMessageId = "44444444-4444-4444-8444-444444444444";
    const { tx, spies } = createMockTx({
      messageRows: [
        {
          id: MESSAGE_ID,
          metadata: null,
          content: "First https://cdn.example.com/report.pdf?sig=1",
        },
        {
          id: secondMessageId,
          metadata: JSON.stringify({
            toolResults: [
              {
                toolCallId: "tc-2",
                toolName: "export",
                result: {
                  url: "https://cdn.example.com/report.pdf?sig=2",
                  summary: "Keep summary",
                },
              },
            ],
          }),
          content: "Second copy",
        },
      ],
    });
    mockTransaction.mockImplementation(async (cb) => cb(tx));

    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      url: "https://cdn.example.com/report.pdf?sig=9",
    });

    expect(res.ok).toBe(true);
    expect(spies.updateSet).toHaveBeenCalledTimes(2);
    expect(spies.updateSet).toHaveBeenNthCalledWith(1, {
      content: "First [deleted]",
    });
    expect(spies.updateSet).toHaveBeenNthCalledWith(2, {
      metadata: JSON.stringify({
        toolResults: [
          {
            toolCallId: "tc-2",
            toolName: "export",
            result: {
              url: "[deleted]",
              summary: "Keep summary",
            },
          },
        ],
      }),
    });
  });

  it("returns NOT_FOUND when neither attachment row nor message refs match", async () => {
    const { tx } = createMockTx({
      messageRow: { id: MESSAGE_ID, metadata: null, content: "Nothing here" },
      deletedAttachments: [],
    });
    mockTransaction.mockImplementation(async (cb) => cb(tx));

    const res = await deleteChatFile({
      chatId: CHAT_ID,
      messageId: MESSAGE_ID,
      attachmentId: ATTACHMENT_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
  });
});
