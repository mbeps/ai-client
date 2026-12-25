const { mockGetAccess } = vi.hoisted(() => ({
  mockGetAccess: vi.fn(),
}));

vi.mock("@/lib/permissions/get-access", () => ({
  getAccess: mockGetAccess,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cloneChatWithMessages,
  formatDerivedChatTitle,
} from "@/lib/chat/clone-chat-messages";
import type { ChatRow } from "@/types/chat/chat-row";
import type { MessageRow } from "@/types/message/message-row";

function makeChatRow(overrides: Partial<ChatRow> = {}): ChatRow {
  return {
    id: "source-chat",
    title: "Source Chat",
    userId: "user-1",
    projectId: "proj-1",
    agentId: "agent-1",
    knowledgebaseId: "kb-1",
    workflowId: null,
    currentLeafId: "m2",
    forkedFromChatId: null,
    forkedFromMessageId: null,
    forkPointMessageId: null,
    forkGroupId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function makeMessageRow(
  overrides: Partial<MessageRow> & { id: string },
): MessageRow {
  return {
    chatId: "source-chat",
    role: "user",
    content: "Hello",
    parentId: null,
    metadata: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function createMockTx(options?: {
  attachments?: unknown[];
  scratchpads?: unknown[];
}) {
  const insertedBatches: unknown[][] = [];
  const insertedChats: unknown[] = [];
  let selectCall = 0;

  const tx = {
    insert: vi.fn((_table: unknown) => ({
      values: vi.fn((val: unknown) => {
        if (Array.isArray(val)) {
          insertedBatches.push(val);
          return Promise.resolve();
        }
        insertedChats.push(val);
        return {
          returning: vi.fn(() => Promise.resolve([val])),
        };
      }),
    })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          selectCall += 1;
          if (selectCall === 1) {
            return Promise.resolve(options?.attachments ?? []);
          }
          return Promise.resolve(options?.scratchpads ?? []);
        }),
      })),
    })),
  };

  return {
    tx: tx as unknown as Parameters<typeof cloneChatWithMessages>[0]["tx"],
    insertedChats,
    insertedBatches,
  };
}

describe("formatDerivedChatTitle", () => {
  it("appends suffix when under 255 chars", () => {
    expect(formatDerivedChatTitle("My Chat", " (Fork)")).toBe("My Chat (Fork)");
  });

  it("truncates base title so total length never exceeds 255 chars", () => {
    const longTitle = "a".repeat(300);
    const result = formatDerivedChatTitle(longTitle, " (Fork)");
    expect(result.length).toBe(255);
    expect(result.endsWith(" (Fork)")).toBe(true);
  });
});

describe("cloneChatWithMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAccess.mockResolvedValue(null);
  });

  it("clones an empty chat without querying attachments or scratchpads", async () => {
    const { tx, insertedChats, insertedBatches } = createMockTx();

    const result = await cloneChatWithMessages({
      tx,
      userId: "user-1",
      sourceChat: makeChatRow(),
      sourceMessages: [],
      currentLeafSourceId: null,
      title: "Empty Copy",
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
    });

    expect(insertedChats).toHaveLength(1);
    expect(insertedBatches).toHaveLength(0);
    expect(result.title).toBe("Empty Copy");
    expect(result.currentLeafId).toBeNull();
    expect(result.forkPointMessageId).toBeNull();
    expect(result.workflowId).toBeNull();
    expect(result.projectId).toBe("proj-1");
    expect(result.agentId).toBe("agent-1");
    expect(result.knowledgebaseId).toBe("kb-1");
  });

  it("remaps message IDs, parentIds, metadata, attachments, and scratchpads", async () => {
    const sourceMessages = [
      makeMessageRow({
        id: "m1",
        role: "user",
        metadata: JSON.stringify({ model: "gpt-5" }),
      }),
      makeMessageRow({
        id: "m2",
        role: "assistant",
        parentId: "m1",
        metadata: JSON.stringify({
          parentUserMessageId: "m1",
          pendingApprovals: [{ id: "dead-approval" }],
          model: "gpt-5",
        }),
      }),
      makeMessageRow({
        id: "m3",
        role: "assistant",
        parentId: "missing-parent",
        metadata: JSON.stringify({
          parentUserMessageId: "missing-user",
        }),
      }),
      makeMessageRow({
        id: "m4",
        role: "assistant",
        parentId: "m2",
        metadata: "not-valid-json{",
      }),
      makeMessageRow({
        id: "m5",
        role: "assistant",
        parentId: "m2",
        metadata: "[]",
      }),
    ];

    const { tx, insertedChats, insertedBatches } = createMockTx({
      attachments: [
        {
          id: "att-1",
          messageId: "m1",
          workflowRunId: null,
          userId: "user-1",
          name: "doc.pdf",
          mimeType: "application/pdf",
          size: 123,
          key: "s3/shared/key",
          extractedText: "hello",
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
        {
          id: "att-2",
          messageId: null,
          workflowRunId: null,
          userId: "user-1",
          name: "orphan.txt",
          mimeType: "text/plain",
          size: 5,
          key: "s3/orphan",
          extractedText: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
        {
          id: "att-3",
          messageId: "unmapped-msg",
          workflowRunId: null,
          userId: "user-1",
          name: "unmapped.txt",
          mimeType: "text/plain",
          size: 3,
          key: "s3/unmapped",
          extractedText: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
      scratchpads: [
        {
          id: "sp-1",
          chatId: "source-chat",
          messageId: "m2",
          filePath: "notes.md",
          content: "draft",
          writtenByRole: "researcher",
          version: 2,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });

    const result = await cloneChatWithMessages({
      tx,
      userId: "user-1",
      sourceChat: makeChatRow(),
      sourceMessages,
      currentLeafSourceId: "m2",
      title: "Source Chat (Fork)",
      forkedFromChatId: "source-chat",
      forkedFromMessageId: "m2",
      forkGroupId: "group-1",
    });

    expect(insertedChats).toHaveLength(1);
    const msgBatch = insertedBatches[0] as Array<Record<string, unknown>>;
    expect(msgBatch).toHaveLength(5);

    const newM1Id = msgBatch[0].id as string;
    const newM2Id = msgBatch[1].id as string;
    expect(newM1Id).not.toBe("m1");
    expect(result.currentLeafId).toBe(newM2Id);
    expect(result.forkPointMessageId).toBe(newM2Id);
    expect(result.forkedFromChatId).toBe("source-chat");
    expect(result.forkedFromMessageId).toBe("m2");
    expect(result.forkGroupId).toBe("group-1");

    expect(msgBatch[1].parentId).toBe(newM1Id);
    const m2Meta = JSON.parse(msgBatch[1].metadata as string);
    expect(m2Meta.parentUserMessageId).toBe(newM1Id);
    expect(m2Meta.pendingApprovals).toBeUndefined();

    expect(msgBatch[2].parentId).toBeNull();
    const m3Meta = JSON.parse(msgBatch[2].metadata as string);
    expect(m3Meta.parentUserMessageId).toBeUndefined();

    expect(msgBatch[3].metadata).toBe("not-valid-json{");
    expect(msgBatch[4].metadata).toBe("[]");

    const attBatch = insertedBatches[1] as Array<Record<string, unknown>>;
    expect(attBatch).toHaveLength(3);
    expect(attBatch[0].messageId).toBe(newM1Id);
    expect(attBatch[0].key).toBe("s3/shared/key");
    expect(attBatch[1].messageId).toBeNull();
    expect(attBatch[2].messageId).toBeNull();

    const spBatch = insertedBatches[2] as Array<Record<string, unknown>>;
    expect(spBatch).toHaveLength(1);
    expect(spBatch[0].chatId).toBe(result.id);
    expect(spBatch[0].messageId).toBe(newM2Id);
    expect(spBatch[0].writtenByRole).toBe("researcher");
  });

  it("chunks inserts when cloning more than 500 messages", async () => {
    const manyMessages = Array.from({ length: 501 }, (_, i) =>
      makeMessageRow({ id: `m-${i}` }),
    );
    const { tx, insertedBatches } = createMockTx();

    await cloneChatWithMessages({
      tx,
      userId: "user-1",
      sourceChat: makeChatRow(),
      sourceMessages: manyMessages,
      currentLeafSourceId: "missing-leaf",
      title: "Big Copy",
      forkedFromChatId: null,
      forkedFromMessageId: "missing-fork-msg",
      forkGroupId: null,
    });

    expect(insertedBatches).toHaveLength(2);
    expect(insertedBatches[0]).toHaveLength(500);
    expect(insertedBatches[1]).toHaveLength(1);
  });

  it("nulls unshared parent references on cross-owner clone while keeping usable and built-in refs", async () => {
    mockGetAccess.mockImplementation(
      async (_userId: string, kind: string, id: string) => {
        if (kind === "project" && id === "proj-shared") {
          return { role: "user", ownerId: "owner-1" };
        }
        if (kind === "knowledgebase" && id === "kb-viewer-only") {
          return { role: "viewer", ownerId: "owner-1" };
        }
        return null;
      },
    );

    const { tx } = createMockTx();
    const res1 = await cloneChatWithMessages({
      tx,
      userId: "actor-1",
      sourceChat: makeChatRow({
        userId: "owner-1",
        projectId: "proj-shared",
        agentId: "builtin:researcher",
        knowledgebaseId: "kb-viewer-only",
      }),
      sourceMessages: [],
      currentLeafSourceId: null,
      title: "Shared Fork",
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
    });
    expect(res1.projectId).toBe("proj-shared");
    expect(res1.agentId).toBe("builtin:researcher");
    expect(res1.knowledgebaseId).toBeNull();

    const { tx: tx2 } = createMockTx();
    const res2 = await cloneChatWithMessages({
      tx: tx2,
      userId: "actor-1",
      sourceChat: makeChatRow({
        userId: "owner-1",
        projectId: null,
        agentId: "private-agent",
        knowledgebaseId: null,
      }),
      sourceMessages: [],
      currentLeafSourceId: null,
      title: "Null Refs Fork",
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
    });
    expect(res2.projectId).toBeNull();
    expect(res2.agentId).toBeNull();
    expect(res2.knowledgebaseId).toBeNull();
  });

  it("remaps attachmentIds recursively inside metadata.toolResults while preserving unmapped ids and non-JSON values", async () => {
    const sourceMessages = [
      makeMessageRow({
        id: "m1",
        role: "assistant",
        metadata: JSON.stringify({
          model: "gpt-5",
          toolResults: [
            {
              toolCallId: "tc-1",
              toolName: "download_file",
              result: {
                attachmentId: "att-1",
                s3Persisted: true,
                nested: [{ attachmentId: "att-external" }, null, undefined, 42],
              },
            },
            {
              toolCallId: "tc-2",
              toolName: "export_json_string",
              result: JSON.stringify({
                items: [{ attachmentId: "att-1" }],
              }),
            },
            {
              toolCallId: "tc-3",
              toolName: "plain_text",
              result: "just plain text",
            },
            {
              toolCallId: "tc-4",
              toolName: "broken_json",
              result: "{not valid json",
            },
            {
              toolCallId: "tc-5",
              toolName: "null_res",
              result: null,
            },
          ],
        }),
      }),
    ];

    const { tx, insertedBatches } = createMockTx({
      attachments: [
        {
          id: "att-1",
          messageId: "m1",
          workflowRunId: null,
          userId: "user-1",
          name: "report.xlsx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          size: 100,
          key: "s3/report",
          extractedText: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });

    await cloneChatWithMessages({
      tx,
      userId: "user-1",
      sourceChat: makeChatRow(),
      sourceMessages,
      currentLeafSourceId: "m1",
      title: "Clone With Tool Files",
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
    });

    const msgBatch = insertedBatches[0] as Array<Record<string, unknown>>;
    const attBatch = insertedBatches[1] as Array<Record<string, unknown>>;
    const clonedAttId = attBatch[0].id as string;
    expect(clonedAttId).not.toBe("att-1");

    const clonedMeta = JSON.parse(msgBatch[0].metadata as string);
    expect(clonedMeta.toolResults[0].result.attachmentId).toBe(clonedAttId);
    expect(clonedMeta.toolResults[0].result.nested[0].attachmentId).toBe(
      "att-external",
    );
    expect(clonedMeta.toolResults[0].result.nested[1]).toBeNull();
    expect(clonedMeta.toolResults[0].result.nested[3]).toBe(42);
    expect(JSON.parse(clonedMeta.toolResults[1].result)).toEqual({
      items: [{ attachmentId: clonedAttId }],
    });
    expect(clonedMeta.toolResults[2].result).toBe("just plain text");
    expect(clonedMeta.toolResults[3].result).toBe("{not valid json");
    expect(clonedMeta.toolResults[4].result).toBeNull();
  });

  it("preserves exact JSON formatting when toolResults contains no remapped attachmentIds", async () => {
    const unchangedJson = '{ "note":  "keep spacing", "id": "other" }';
    const sourceMessages = [
      makeMessageRow({
        id: "m1",
        role: "assistant",
        metadata: JSON.stringify({
          toolResults: [{ toolName: "echo", result: unchangedJson }],
        }),
      }),
    ];

    const { tx, insertedBatches } = createMockTx({
      attachments: [
        {
          id: "att-1",
          messageId: "m1",
          workflowRunId: null,
          userId: "user-1",
          name: "doc.txt",
          mimeType: "text/plain",
          size: 10,
          key: "s3/doc",
          extractedText: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });

    await cloneChatWithMessages({
      tx,
      userId: "user-1",
      sourceChat: makeChatRow(),
      sourceMessages,
      currentLeafSourceId: "m1",
      title: "Clone Unchanged JSON",
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
    });

    const msgBatch = insertedBatches[0] as Array<Record<string, unknown>>;
    const clonedMeta = JSON.parse(msgBatch[0].metadata as string);
    expect(clonedMeta.toolResults[0].result).toBe(unchangedJson);
  });
});
