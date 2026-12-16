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

const mockIngestDocument = vi.hoisted(() => vi.fn());
const mockSyncKnowledgebaseIndexStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/ingest", () => ({
  ingestDocument: mockIngestDocument,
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

    it("calls ingestDocument inside step.run pipeline", async () => {
      mockIngestDocument.mockResolvedValueOnce({
        chunkCount: 3,
        tokenCount: 15,
      });

      const fn = (ingestKbDocumentFunction as any).fn;
      const result = await fn({
        event: {
          data: {
            documentId: "doc-1",
            userId: "user-1",
          },
        },
        step: mockStep,
      });

      expect(mockStep.run).toHaveBeenCalledWith(
        "ingest-document-pipeline",
        expect.any(Function),
      );
      expect(mockIngestDocument).toHaveBeenCalledWith("doc-1", "user-1", {
        markFailedOnRetriableError: false,
      });
      expect(result).toEqual({ success: true, documentId: "doc-1" });
    });

    it("passes markFailedOnRetriableError: true on final retry attempt (attempt >= 2)", async () => {
      mockIngestDocument.mockResolvedValueOnce({
        chunkCount: 1,
        tokenCount: 5,
      });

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

      expect(mockIngestDocument).toHaveBeenCalledWith("doc-1", "user-1", {
        markFailedOnRetriableError: true,
      });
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
          statusMessage: "Retries exhausted",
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
          statusMessage: "Document ingestion failed.",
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
      const { AppException } = await import("@/lib/error/app-exception");
      const { ERROR_CODE } = await import("@/lib/error/error-code");
      const { NonRetriableError } = await import("inngest");

      mockIngestDocument.mockRejectedValueOnce(
        new AppException({
          code: ERROR_CODE.NOT_FOUND,
          message: "Document not found",
        }),
      );

      const fn = (ingestKbDocumentFunction as any).fn;
      await expect(
        fn({
          event: { data: { documentId: "doc-missing", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow(NonRetriableError);

      mockIngestDocument.mockRejectedValueOnce(
        new AppException({
          code: ERROR_CODE.PROVIDER_NOT_CONFIGURED,
          message: "No provider",
        }),
      );
      await expect(
        fn({
          event: { data: { documentId: "doc-no-provider", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow(NonRetriableError);
    });

    it("rethrows general unexpected error as retriable", async () => {
      mockIngestDocument.mockRejectedValueOnce(new Error("Transient network glitch"));

      const fn = (ingestKbDocumentFunction as any).fn;
      await expect(
        fn({
          event: { data: { documentId: "doc-transient", userId: "user-1" } },
          step: mockStep,
        }),
      ).rejects.toThrow("Transient network glitch");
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

