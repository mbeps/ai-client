import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAbortChatStream,
  mockInngestSend,
  mockDeletePointsByKbIds,
  mockDeleteObjects,
  mockSweepOrphanedAttachmentKeys,
  mockLog,
} = vi.hoisted(() => ({
  mockAbortChatStream: vi.fn(),
  mockInngestSend: vi.fn(),
  mockDeletePointsByKbIds: vi.fn(),
  mockDeleteObjects: vi.fn(),
  mockSweepOrphanedAttachmentKeys: vi.fn(),
  mockLog: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/chat/abort-chat-stream", () => ({
  abortChatStream: mockAbortChatStream,
}));
vi.mock("@/lib/inngest/client", () => ({
  inngest: { send: mockInngestSend },
}));
vi.mock("@/lib/rag/qdrant/delete-points-by-kb-ids", () => ({
  deletePointsByKbIds: mockDeletePointsByKbIds,
}));
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObjects: mockDeleteObjects,
}));
vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));
vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

import { purgeUserExternalData } from "@/lib/user/purge-user-external-data";

describe("purgeUserExternalData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAbortChatStream.mockResolvedValue(true);
    mockInngestSend.mockResolvedValue(undefined);
    mockDeletePointsByKbIds.mockResolvedValue(undefined);
    mockDeleteObjects.mockResolvedValue(undefined);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
  });

  it("cancels all active jobs, sweeps ref-counted attachments, and deletes Qdrant/S3 KB data", async () => {
    await purgeUserExternalData({
      userId: "user-a",
      attachmentKeys: ["att-1", "att-2"],
      kbIds: ["kb-1"],
      kbS3Keys: ["kb/doc.pdf", "kb/doc.pdf.extracted.md"],
      activeChatIds: ["chat-1"],
      activeWorkflowRunIds: ["run-1"],
      activeTranslationIds: ["tr-1"],
      activeReindexKbIds: ["kb-1"],
      activeDocumentIngestTargets: [{ documentId: "doc-1", kbId: "kb-1" }],
    });

    expect(mockAbortChatStream).toHaveBeenCalledWith("chat-1", "user-a");
    expect(mockInngestSend).toHaveBeenCalledWith([
      { name: "workflows/run.cancel", data: { runId: "run-1" } },
      { name: "workflows/translate.cancel", data: { translationId: "tr-1" } },
      { name: "knowledgebase/reindex.cancel", data: { kbId: "kb-1" } },
      {
        name: "knowledgebase/document.cancel",
        data: { documentId: "doc-1", kbId: "kb-1" },
      },
    ]);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "att-1",
      "att-2",
    ]);
    expect(mockDeletePointsByKbIds).toHaveBeenCalledWith(["kb-1"]);
    expect(mockDeleteObjects).toHaveBeenCalledWith([
      "kb/doc.pdf",
      "kb/doc.pdf.extracted.md",
    ]);
  });

  it("logs warnings and continues when best-effort steps fail", async () => {
    mockAbortChatStream.mockRejectedValueOnce(new Error("abort boom"));
    mockInngestSend.mockRejectedValueOnce("send string err");
    mockDeletePointsByKbIds.mockRejectedValueOnce(new Error("qdrant boom"));

    await expect(
      purgeUserExternalData({
        userId: "user-b",
        attachmentKeys: [],
        kbIds: ["kb-1"],
        kbS3Keys: [],
        activeChatIds: ["chat-1"],
        activeWorkflowRunIds: ["run-1"],
        activeTranslationIds: [],
        activeReindexKbIds: [],
        activeDocumentIngestTargets: [],
      }),
    ).resolves.toBeUndefined();

    expect(mockLog.warn).toHaveBeenCalledTimes(3);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([]);
    expect(mockDeleteObjects).not.toHaveBeenCalled();

    // Non-Error rejections for abortChatStream & deletePointsByKbIds
    mockAbortChatStream.mockRejectedValueOnce("abort str");
    mockDeletePointsByKbIds.mockRejectedValueOnce("qdrant str");
    mockInngestSend.mockRejectedValueOnce(new Error("send err"));

    await purgeUserExternalData({
      userId: "user-c",
      attachmentKeys: [],
      kbIds: ["kb-2"],
      kbS3Keys: [],
      activeChatIds: ["chat-2"],
      activeWorkflowRunIds: ["run-2"],
      activeTranslationIds: [],
      activeReindexKbIds: [],
      activeDocumentIngestTargets: [],
    });

    expect(mockLog.warn).toHaveBeenCalledTimes(6);
  });

  it("skips empty Inngest, Qdrant, and KB S3 operations", async () => {
    await purgeUserExternalData({
      userId: "user-empty",
      attachmentKeys: [],
      kbIds: [],
      kbS3Keys: [],
      activeChatIds: [],
      activeWorkflowRunIds: [],
      activeTranslationIds: [],
      activeReindexKbIds: [],
      activeDocumentIngestTargets: [],
    });

    expect(mockAbortChatStream).not.toHaveBeenCalled();
    expect(mockInngestSend).not.toHaveBeenCalled();
    expect(mockDeletePointsByKbIds).not.toHaveBeenCalled();
    expect(mockDeleteObjects).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([]);
  });
});
