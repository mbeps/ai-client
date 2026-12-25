import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockAbortRegistryHas } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockAbortRegistryHas: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    selectDistinct: mockSelect,
  },
}));

vi.mock("@/lib/chat/chat-abort-registry", () => ({
  chatAbortRegistry: {
    has: mockAbortRegistryHas,
  },
}));

vi.mock("@/lib/rag/ocr-sidecar-key", () => ({
  getExtractedSidecarKey: (key: string) => `${key}.extracted.md`,
}));

import { collectUserExternalRefs } from "@/lib/user/collect-user-external-refs";

function makeChain(rows: unknown[]) {
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => Promise.resolve(rows)),
  };
  return chain;
}

describe("collectUserExternalRefs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAbortRegistryHas.mockReturnValue(false);
  });

  it("collects direct, collaborator chat/workflow attachments, PDF sidecars, and active jobs", async () => {
    mockSelect
      .mockReturnValueOnce(makeChain([{ key: "u/a1" }, { key: "shared/k1" }]))
      .mockReturnValueOnce(
        makeChain([{ key: "collab/c1" }, { key: "shared/k1" }]),
      )
      .mockReturnValueOnce(makeChain([{ key: "collab/w1" }]))
      .mockReturnValueOnce(makeChain([{ id: "chat-1" }, { id: "chat-2" }]))
      .mockReturnValueOnce(makeChain([{ id: "wf-1" }]))
      .mockReturnValueOnce(
        makeChain([
          { id: "kb-1", indexStatus: "indexing" },
          { id: "kb-2", indexStatus: "ready" },
        ]),
      )
      .mockReturnValueOnce(makeChain([{ id: "tr-1" }]))
      .mockReturnValueOnce(makeChain([{ id: "run-1" }]))
      .mockReturnValueOnce(makeChain([{ key: "collab/wf-chat-1" }]))
      .mockReturnValueOnce(
        makeChain([
          {
            id: "doc-1",
            kbId: "kb-1",
            s3Key: "kb/doc-1.pdf",
            mimeType: "application/pdf",
            status: "processing",
          },
          {
            id: "doc-2",
            kbId: "kb-2",
            s3Key: "kb/doc-2.txt",
            mimeType: "text/plain",
            status: "ready",
          },
        ]),
      );

    mockAbortRegistryHas.mockImplementation((chatId: string) =>
      chatId === "chat-2",
    );

    const snapshot = await collectUserExternalRefs("user-a");

    expect(snapshot).toEqual({
      userId: "user-a",
      attachmentKeys: [
        "u/a1",
        "shared/k1",
        "collab/c1",
        "collab/w1",
        "collab/wf-chat-1",
      ],
      kbIds: ["kb-1", "kb-2"],
      kbS3Keys: ["kb/doc-1.pdf", "kb/doc-1.pdf.extracted.md", "kb/doc-2.txt"],
      activeChatIds: ["chat-2"],
      activeWorkflowRunIds: ["run-1"],
      activeTranslationIds: ["tr-1"],
      activeReindexKbIds: ["kb-1"],
      activeDocumentIngestTargets: [{ documentId: "doc-1", kbId: "kb-1" }],
    });
  });

  it("skips kbDocument query when user owns no knowledge bases or workflows", async () => {
    mockSelect
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]))
      .mockReturnValueOnce(makeChain([]));

    const snapshot = await collectUserExternalRefs("user-empty");

    expect(mockSelect).toHaveBeenCalledTimes(8);
    expect(snapshot).toEqual({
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
  });
});
