import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "update", "set"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.where = vi.fn();
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockIngestDocumentExtractStage = vi.hoisted(() => vi.fn());
const mockIngestDocumentFinalizeStage = vi.hoisted(() => vi.fn());
const mockSyncKnowledgebaseIndexStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/ingest", () => ({
  ingestDocumentExtractStage: mockIngestDocumentExtractStage,
  ingestDocumentFinalizeStage: mockIngestDocumentFinalizeStage,
  NON_RETRIABLE_INGEST_CODES: new Set([
    "NOT_FOUND",
    "RAG_EXTRACTION_EMPTY",
    "PROVIDER_NOT_CONFIGURED",
    "INVALID_API_KEY",
    "FILE_TOO_LARGE",
  ]),
  syncKnowledgebaseIndexStatus: mockSyncKnowledgebaseIndexStatus,
}));

import { ingestKbDocumentFunction } from "@/lib/inngest/functions/kb-ingest";
import { reindexKbFunction } from "@/lib/inngest/functions/kb-reindex";
import { inngest } from "@/lib/inngest/client";

// Step mock helper executing step.run callbacks
const mockStep = {
  run: vi.fn(async (_name: string, fn: () => any) => fn()),
};

describe("KB Inngest Functions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("ingestKbDocumentFunction", () => {
    it("is configured with a documentId singleton skip policy", () => {
      expect((ingestKbDocumentFunction as any).opts.singleton).toEqual({
        key: "event.data.documentId",
        mode: "skip",
      });
    });

    it("is configured with cancelOn triggers for document and reindex cancellation", () => {
      expect((ingestKbDocumentFunction as any).opts.cancelOn).toEqual([
        {
          event: "knowledgebase/document.cancel",
          if: "async.data.documentId == event.data.documentId",
        },
        {
          event: "knowledgebase/reindex.cancel",
          if: "async.data.kbId == event.data.kbId",
        },
      ]);
    });

    it("is configured with per-user concurrency limit of 3", () => {
      expect((ingestKbDocumentFunction as any).opts.concurrency).toEqual([
        { key: "event.data.userId", limit: 3 },
      ]);
    });

    it("runs extract-and-embed then metadata-relations-and-finalize before reconciling KB status", async () => {
      const stageResult = {
        deleted: false as const,
        ragMode: "hybrid" as const,
        chunkCount: 3,
        tokenCount: 15,
        truncated: false,
        metadataSample: "[Chunk 0]\nhello",
        deterministicToc: [],
        deterministicDocType: "general" as const,
        deterministicSummary: "hello",
      };
      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: true, value: stageResult });
      mockIngestDocumentFinalizeStage.mockResolvedValueOnce({ ok: true, value: { deleted: false } });

      const fn = (ingestKbDocumentFunction as any).fn;
      const result = await fn({
        event: {
          data: {
            documentId: "doc-1",
            userId: "user-1",
            kbId: "kb-1",
          },
        },
        step: mockStep,
      });

      expect(mockStep.run).toHaveBeenNthCalledWith(
        1,
        "extract-and-embed",
        expect.any(Function),
      );
      expect(mockStep.run).toHaveBeenNthCalledWith(
        2,
        "metadata-relations-and-finalize",
        expect.any(Function),
      );
      expect(mockIngestDocumentExtractStage).toHaveBeenCalledWith(
        "doc-1",
        "user-1",
        { markFailedOnRetriableError: false },
      );
      expect(mockIngestDocumentFinalizeStage).toHaveBeenCalledWith(
        "doc-1",
        "user-1",
        stageResult,
        { markFailedOnRetriableError: false, kbId: "kb-1" },
      );
      expect(mockStep.run).toHaveBeenNthCalledWith(3, "reconcile-knowledgebase-status", expect.any(Function));
      expect(result).toEqual({ success: true, documentId: "doc-1" });
    });

    it("returns deleted: true when step 2 detects concurrent deletion", async () => {
      const stageResult = {
        deleted: false as const,
        ragMode: "hybrid" as const,
        chunkCount: 2,
        tokenCount: 10,
        truncated: false,
        metadataSample: "[Chunk 0]\nhello",
        deterministicToc: [],
        deterministicDocType: "general" as const,
        deterministicSummary: "hello",
      };
      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: true, value: stageResult });
      mockIngestDocumentFinalizeStage.mockResolvedValueOnce({ ok: true, value: { deleted: true } });

      const fn = (ingestKbDocumentFunction as any).fn;
      const result = await fn({
        event: {
          data: {
            documentId: "doc-del-s2",
            userId: "user-1",
            kbId: "kb-1",
          },
        },
        step: mockStep,
      });

      expect(result).toEqual({
        success: true,
        documentId: "doc-del-s2",
        deleted: true,
      });
    });

    it("skips step 2 when step 1 detects concurrent deletion", async () => {
      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: true, value: { deleted: true } });

      const fn = (ingestKbDocumentFunction as any).fn;
      const result = await fn({
        event: { data: { documentId: "doc-del", userId: "user-1" } },
        step: mockStep,
      });

      expect(mockStep.run).toHaveBeenCalledTimes(1);
      expect(mockIngestDocumentFinalizeStage).not.toHaveBeenCalled();
      expect(result).toEqual({
        success: true,
        documentId: "doc-del",
        deleted: true,
      });
    });

    it("passes markFailedOnRetriableError: true on final retry attempt (attempt >= 2)", async () => {
      const stageResult = {
        deleted: false as const,
        ragMode: "vector" as const,
        chunkCount: 1,
        tokenCount: 5,
        truncated: false,
        metadataSample: "",
        deterministicToc: [],
        deterministicDocType: "general" as const,
        deterministicSummary: "",
      };
      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: true, value: stageResult });
      mockIngestDocumentFinalizeStage.mockResolvedValueOnce({ ok: true, value: { deleted: false } });

      const fn = (ingestKbDocumentFunction as any).fn;
      await fn({
        event: {
          data: {
            documentId: "doc-1",
            userId: "user-1",
          },
        },
        step: mockStep,
        attempt: 2,
      });

      expect(mockIngestDocumentExtractStage).toHaveBeenCalledWith(
        "doc-1",
        "user-1",
        { markFailedOnRetriableError: true },
      );
      expect(mockIngestDocumentFinalizeStage).toHaveBeenCalledWith(
        "doc-1",
        "user-1",
        stageResult,
        { markFailedOnRetriableError: true },
      );
    });

    it("marks stuck pending/processing doc failed and syncs KB status in onFailure", async () => {
      const onFailure = (ingestKbDocumentFunction as any).opts.onFailure;
      expect(onFailure).toBeDefined();

      chainable.where.mockResolvedValueOnce(undefined);

      await onFailure({
        event: {
          data: {
            event: {
              data: {
                documentId: "doc-1",
                kbId: "kb-1",
              },
            },
            error: { message: "Retries exhausted" },
          },
        },
      });

      expect(chainable.update).toHaveBeenCalled();
      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "failed",
          statusMessage: "Document ingestion failed. Please try again.",
        }),
      );
      expect(mockSyncKnowledgebaseIndexStatus).toHaveBeenCalledWith("kb-1");

      chainable.where.mockResolvedValueOnce(undefined);
      await onFailure({
        event: {
          data: {
            event: { data: { documentId: "doc-2" } },
          },
        },
      });
      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "failed",
          statusMessage: "Document ingestion failed. Please try again.",
        }),
      );

      chainable.update.mockClear();
      mockSyncKnowledgebaseIndexStatus.mockClear();
      await onFailure({
        event: {
          data: {
            event: { data: {} },
          },
        },
      });
      expect(chainable.update).not.toHaveBeenCalled();
      expect(mockSyncKnowledgebaseIndexStatus).not.toHaveBeenCalled();
    });

    it("throws NonRetriableError for known non-retriable ingestion error codes", async () => {
      const { NonRetriableError } = await import("inngest");

      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: false, error: { kind: "permanent", message: "Document not found" } });

      const fn = (ingestKbDocumentFunction as any).fn;
      await expect(
        fn({
          event: { data: { documentId: "doc-missing", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow(NonRetriableError);

      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: true, value: {
        deleted: false,
        ragMode: "hybrid",
        chunkCount: 1,
        tokenCount: 1,
        truncated: false,
        metadataSample: "a",
        deterministicToc: [],
        deterministicDocType: "general",
        deterministicSummary: "a",
      } });
      mockIngestDocumentFinalizeStage.mockResolvedValueOnce({ ok: false, error: { kind: "permanent", message: "No provider" } });
      await expect(
        fn({
          event: { data: { documentId: "doc-no-provider", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow(NonRetriableError);
    });

    it.each([
      { kind: "retryable", expected: "Transient network glitch" },
      { kind: "unknown", expected: "Unhandled ingestion stage outcome" },
    ])("rejects the durable step on a $kind outcome", async ({ kind, expected }) => {
      mockIngestDocumentExtractStage.mockResolvedValueOnce({ ok: false, error: { kind, message: "Transient network glitch" } });

      const fn = (ingestKbDocumentFunction as any).fn;
      await expect(
        fn({
          event: { data: { documentId: "doc-transient", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow(expected);
    });
  });

  describe("reindexKbFunction", () => {
    it("is configured with a kbId singleton cancel policy", () => {
      expect((reindexKbFunction as any).opts.singleton).toEqual({
        key: "event.data.kbId",
        mode: "cancel",
      });
    });

    it("is configured with cancelOn triggers for reindex cancellation", () => {
      expect((reindexKbFunction as any).opts.cancelOn).toEqual([
        {
          event: "knowledgebase/reindex.cancel",
          if: "async.data.kbId == event.data.kbId",
        },
      ]);
    });

    it("marks indexing, sets status, and fans out ingestion events for all documents with deterministic event IDs", async () => {
      // 1: select kb; 2: select docs
      let whereCall = 0;
      chainable.where.mockImplementation(() => {
        whereCall++;
        if (whereCall === 1 || whereCall === 5) return Promise.resolve([{ id: "kb-1" }]);
        if (whereCall === 4)
          return Promise.resolve([{ id: "doc-1" }, { id: "doc-2" }]);
        return Promise.resolve([]);
      });

      const fn = (reindexKbFunction as any).fn;
      const result = await fn({
        event: {
          id: "reindex-evt-1",
          data: {
            kbId: "kb-1",
            userId: "user-1",
          },
        },
        step: mockStep,
      });

      expect(mockStep.run).toHaveBeenCalledWith(
        "mark-indexing-and-fetch-docs",
        expect.any(Function),
      );
      expect(mockStep.run).toHaveBeenCalledWith(
        "fan-out-doc-ingest",
        expect.any(Function),
      );
      expect(chainable.set).toHaveBeenCalledWith({
        status: "pending",
        statusMessage: null,
        ingestSteps: {
          uploading: { status: "completed" },
          extracting: { status: "pending" },
          embedding: { status: "pending" },
          metadata: { status: "pending" },
          relations: { status: "pending" },
        },
        updatedAt: expect.any(Date),
      });
      expect(inngest.send).toHaveBeenCalledWith([
        {
          id: "reindex-evt-1:doc-1",
          name: "knowledgebase/document.ingest",
          data: { documentId: "doc-1", userId: "user-1", kbId: "kb-1" },
        },
        {
          id: "reindex-evt-1:doc-2",
          name: "knowledgebase/document.ingest",
          data: { documentId: "doc-2", userId: "user-1", kbId: "kb-1" },
        },
      ]);
      expect(result).toEqual({ dispatched: 2 });
    });

    it("skips fan-out when knowledgebase is deleted before fan-out step", async () => {
      let whereCall = 0;
      chainable.where.mockImplementation(() => {
        whereCall++;
        if (whereCall === 1) return Promise.resolve([{ id: "kb-1" }]);
        if (whereCall === 4)
          return Promise.resolve([{ id: "doc-1" }, { id: "doc-2" }]);
        // whereCall 5: kb deleted before fan-out
        return Promise.resolve([]);
      });

      const fn = (reindexKbFunction as any).fn;
      const result = await fn({
        event: {
          id: "reindex-evt-1",
          data: {
            kbId: "kb-1",
            userId: "user-1",
          },
        },
        step: mockStep,
      });

      expect(inngest.send).not.toHaveBeenCalled();
      expect(result).toEqual({ dispatched: 0 });
    });

    it("marks KB ready immediately if there are no documents", async () => {
      let whereCall = 0;
      chainable.where.mockImplementation(() => {
        whereCall++;
        if (whereCall === 1) return Promise.resolve([{ id: "kb-1" }]);
        if (whereCall === 4) return Promise.resolve([]);
        return Promise.resolve([]);
      });

      const fn = (reindexKbFunction as any).fn;
      const result = await fn({
        event: {
          data: {
            kbId: "kb-1",
            userId: "user-1",
          },
        },
        step: mockStep,
      });

      expect(mockStep.run).toHaveBeenCalledWith(
        "mark-ready-empty",
        expect.any(Function),
      );
      expect(result).toEqual({ count: 0 });
    });

    it("throws an error when knowledgebase is not found", async () => {
      chainable.where.mockResolvedValueOnce([]); // no KB found

      const fn = (reindexKbFunction as any).fn;
      await expect(
        fn({
          event: {
            data: {
              kbId: "kb-missing",
              userId: "user-1",
            },
          },
          step: mockStep,
        }),
      ).rejects.toThrow("Knowledge base kb-missing not found");
    });

    it("updates kb to stale on failure when kbId is present and handles missing kbId", async () => {
      const onFailure = (reindexKbFunction as any).opts.onFailure;
      expect(onFailure).toBeDefined();

      await onFailure({
        event: {
          data: {
            event: {
              data: {
                kbId: "kb-failed-1",
              },
            },
          },
        },
      });

      expect(chainable.update).toHaveBeenCalledTimes(2);
      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({ indexStatus: "stale" }),
      );
      expect(chainable.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "failed",
          statusMessage: "Reindex failed before document could be processed.",
        }),
      );

      chainable.update.mockClear();
      await onFailure({
        event: {
          data: {
            event: {
              data: {},
            },
          },
        },
      });

      expect(chainable.update).not.toHaveBeenCalled();
    });

    it("throws NonRetriableError when KB is not found", async () => {
      chainable.where.mockResolvedValueOnce([]);
      const { NonRetriableError } = await import("inngest");
      const fn = (reindexKbFunction as any).fn;
      await expect(
        fn({
          event: {
            data: {
              kbId: "kb-missing",
              userId: "user-1",
            },
          },
          step: mockStep,
        }),
      ).rejects.toBeInstanceOf(NonRetriableError);
    });
  });
});

