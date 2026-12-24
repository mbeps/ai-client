import { beforeEach, describe, expect, it, vi } from "vitest";

const syncKbMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const inngestSendMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const deleteObjectsMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const deletePointsMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/rag/ingest", () => ({
  syncKnowledgebaseIndexStatus: syncKbMock,
}));
vi.mock("@/lib/inngest/client", () => ({
  inngest: { send: inngestSendMock },
}));
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObjects: deleteObjectsMock,
}));
vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({
  deletePointsByDocumentId: deletePointsMock,
}));

import { cleanupDeletedKbDocuments } from "@/lib/storage/delete-kb-documents";

describe("cleanupDeletedKbDocuments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns early when given an empty list", async () => {
    await cleanupDeletedKbDocuments([]);
    expect(syncKbMock).not.toHaveBeenCalled();
    expect(deleteObjectsMock).not.toHaveBeenCalled();
  });

  it("syncs unique pending/processing KBs, cancels runs, deletes S3 + PDF sidecars, and clears Qdrant", async () => {
    await cleanupDeletedKbDocuments([
      {
        id: "doc-1",
        kbId: "kb-1",
        s3Key: "kb/doc-1.pdf",
        mimeType: "application/pdf",
        status: "processing",
      },
      {
        id: "doc-2",
        kbId: "kb-1",
        s3Key: "kb/doc-2.txt",
        mimeType: "text/plain",
        status: "pending",
      },
      {
        id: "doc-3",
        kbId: "kb-2",
        s3Key: "kb/doc-3.md",
        mimeType: "text/markdown",
        status: "ready",
      },
    ]);

    expect(syncKbMock).toHaveBeenCalledTimes(1);
    expect(syncKbMock).toHaveBeenCalledWith("kb-1");
    expect(inngestSendMock).toHaveBeenCalledTimes(3);
    expect(deleteObjectsMock).toHaveBeenCalledWith(
      ["kb/doc-1.pdf", "kb/doc-1.pdf.extracted.md", "kb/doc-2.txt", "kb/doc-3.md"],
      10,
    );
    expect(deletePointsMock).toHaveBeenCalledTimes(3);
  });

  it("swallows downstream cleanup errors without throwing", async () => {
    syncKbMock.mockRejectedValueOnce(new Error("sync fail"));
    inngestSendMock.mockRejectedValueOnce(new Error("inngest fail"));
    deletePointsMock.mockRejectedValueOnce(new Error("qdrant fail"));

    await expect(
      cleanupDeletedKbDocuments([
        {
          id: "doc-1",
          kbId: "kb-1",
          s3Key: "kb/doc-1.pdf",
          mimeType: "application/pdf",
          status: "pending",
        },
      ]),
    ).resolves.toBeUndefined();

    syncKbMock.mockRejectedValueOnce("sync string failure");
    await expect(
      cleanupDeletedKbDocuments([
        {
          id: "doc-2",
          kbId: "kb-1",
          s3Key: "kb/doc-2.pdf",
          mimeType: "application/pdf",
          status: "pending",
        },
      ]),
    ).resolves.toBeUndefined();
  });
});
