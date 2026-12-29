import { beforeEach, describe, expect, it, vi } from "vitest";
import { KB_CONFIG } from "@/config/knowledgebase";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import {
  ingestDocumentExtractStage,
  ingestDocumentFinalizeStage,
  syncKnowledgebaseIndexStatus,
} from "@/lib/rag/ingest";

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));

const s3ClientMock = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("@/lib/storage/s3-instance", () => ({
  S3_BUCKET: "test-bucket",
  s3Client: s3ClientMock,
}));

const runExtractAndEmbedStageMock = vi.hoisted(() => vi.fn());
const runMetadataAndFinalizeStageMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/ingest-pipeline", () => ({
  runExtractAndEmbedStage: runExtractAndEmbedStageMock,
  runMetadataAndFinalizeStage: runMetadataAndFinalizeStageMock,
}));

const deletePointsByDocumentIdMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
);
vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({
  deletePointsByDocumentId: deletePointsByDocumentIdMock,
}));

const deleteObjectMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
);
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: deleteObjectMock,
}));

const isRateLimitErrorMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error/is-rate-limit-error", () => ({
  isRateLimitError: isRateLimitErrorMock,
}));

const normalizeRateLimitMessageMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error/normalize-rate-limit-message", () => ({
  normalizeRateLimitMessage: normalizeRateLimitMessageMock,
}));

function createMockS3Body(bytes: Uint8Array) {
  return {
    async *[Symbol.asyncIterator]() {
      yield bytes;
    },
  };
}

describe("ingest stages & failure handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws error if document not found", async () => {
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };
    dbMock.select.mockReturnValue(mockSelect);

    await expect(ingestDocumentExtractStage("doc-1", "user-1")).resolves.toEqual({ ok: true, value: { deleted: true } });
  });

  it("returns a deleted no-op when document belongs to another user", async () => {
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };
    dbMock.select.mockReturnValue(mockSelect);

    await expect(
      ingestDocumentExtractStage("doc-1", "other-user"),
    ).resolves.toEqual({ ok: true, value: { deleted: true } });
  });

  it.each([false, true])("preserves the oversized-file failure if status reconciliation fails: %s", async (reconciliationFails) => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    if (reconciliationFails) {
      mockSelect.limit.mockRejectedValueOnce(new Error("Index status unavailable"));
    }
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      ContentLength: KB_CONFIG.MAX_FILE_SIZE_BYTES + 1,
      Body: createMockS3Body(new Uint8Array([1])),
    });
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(
      ingestDocumentExtractStage("doc-1", "user-1", {
        markFailedOnRetriableError: false,
      }),
    ).resolves.toMatchObject({ ok: false, error: { kind: "permanent" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("does not mark doc failed on retriable error when markFailedOnRetriableError is false", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    dbMock.select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([doc]),
    });

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1, 2, 3])),
    });
    runExtractAndEmbedStageMock.mockRejectedValueOnce(
      new Error("Transient 503"),
    );
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(
      ingestDocumentExtractStage("doc-1", "user-1", {
        markFailedOnRetriableError: false,
      }),
    ).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });

    expect(chainableUpdate.set).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("still marks doc failed on non-retriable RagExtractionEmptyError even when markFailedOnRetriableError is false", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1])),
    });
    runExtractAndEmbedStageMock.mockRejectedValueOnce(
      new RagExtractionEmptyError("Empty"),
    );
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(
      ingestDocumentExtractStage("doc-1", "user-1", {
        markFailedOnRetriableError: false,
      }),
    ).resolves.toMatchObject({ ok: false, error: { kind: "permanent" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );
    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({ indexStatus: "ready" }),
    );
  });

  it("exports syncKnowledgebaseIndexStatus directly", async () => {
    dbMock.select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    });
    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    await syncKnowledgebaseIndexStatus("kb-1");
    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({ indexStatus: "ready" }),
    );
  });

  it("leaves knowledgebase reconciliation outside document finalization", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]), // no remaining in-flight docs
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    runMetadataAndFinalizeStageMock.mockResolvedValue({
      chunkCount: 1,
      tokenCount: 10,
    });

    await ingestDocumentFinalizeStage("doc-1", "user-1", {
      deleted: false,
      ragMode: "hybrid",
      chunkCount: 1,
      tokenCount: 10,
      truncated: false,
      metadataSample: "",
      deterministicToc: [],
      deterministicDocType: "general",
      deterministicSummary: "",
    });

    expect(runMetadataAndFinalizeStageMock).toHaveBeenCalledOnce();
    expect(chainableUpdate.set).not.toHaveBeenCalled();
  });

  it("finalizes document successfully and leaves knowledgebase status untouched when other in-flight docs remain", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: "doc-2" }]), // doc-2 still in-flight
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    runMetadataAndFinalizeStageMock.mockResolvedValue({
      chunkCount: 1,
      tokenCount: 10,
    });

    await ingestDocumentFinalizeStage("doc-1", "user-1", {
      deleted: false,
      ragMode: "hybrid",
      chunkCount: 1,
      tokenCount: 10,
      truncated: false,
      metadataSample: "",
      deterministicToc: [],
      deterministicDocType: "general",
      deterministicSummary: "",
    });

    expect(runMetadataAndFinalizeStageMock).toHaveBeenCalledOnce();
    expect(chainableUpdate.set).not.toHaveBeenCalledWith(
      expect.objectContaining({
        indexStatus: "indexing",
      }),
    );
    expect(chainableUpdate.set).not.toHaveBeenCalledWith(
      expect.objectContaining({
        indexStatus: "ready",
      }),
    );
  });

  it("handles rate limit error and skips knowledgebase update when in-flight docs remain", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: "doc-2" }]),
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1])),
    });

    const rateLimitErr = new Error("Rate limit");
    runExtractAndEmbedStageMock.mockRejectedValueOnce(rateLimitErr);
    isRateLimitErrorMock.mockReturnValue(true);
    normalizeRateLimitMessageMock.mockReturnValue("Normalized rate limit error");

    await expect(ingestDocumentExtractStage("doc-1", "user-1")).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
      }),
    );
    expect(chainableUpdate.set).not.toHaveBeenCalledWith(
      expect.objectContaining({
        indexStatus: expect.anything(),
      }),
    );
  });

  it("handles generic error and transitions knowledgebase to ready when no in-flight docs remain", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1])),
    });

    const genericErr = new Error("Pipeline corruption");
    runExtractAndEmbedStageMock.mockRejectedValueOnce(genericErr);
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(ingestDocumentExtractStage("doc-1", "user-1")).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
      }),
    );
    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        indexStatus: "ready",
      }),
    );
  });

  it("normalizes raw embedding token limit exceeded errors into user-friendly statusMessage", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1])),
    });

    const tokenErr = new Error(
      'HTTP 400: {"message":"Embedding input has 531 tokens, exceeding the model maximum of 512.","type":"invalid_request_error","code":400,"param":null,"object":"error"}',
    );
    runExtractAndEmbedStageMock.mockRejectedValueOnce(tokenErr);
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(ingestDocumentExtractStage("doc-1", "user-1")).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        statusMessage:
          "Document chunk (531 tokens) exceeds the embedding model maximum of 512 tokens. Select an embedding model with a larger context window or configure a smaller chunk size in Settings.",
      }),
    );
  });

  it("marks the active failed step in ingestSteps when extract stage fails during embedding", async () => {
    const doc = { id: "doc-1", kbId: "kb-1", s3Key: "path/to/doc.pdf" };
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([doc]),
      })
      .mockReturnValue(mockSelect);

    const chainableUpdate = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue(undefined),
    };
    dbMock.update.mockReturnValue(chainableUpdate);

    s3ClientMock.send.mockResolvedValue({
      Body: createMockS3Body(new Uint8Array([1])),
    });

    runExtractAndEmbedStageMock.mockImplementationOnce(
      async (_doc, _buf, _userId, _kbName, onStepChange) => {
        onStepChange?.("extracting");
        onStepChange?.("embedding");
        throw new Error("Embedding API down");
      },
    );
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(ingestDocumentExtractStage("doc-1", "user-1")).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });

    expect(chainableUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        ingestSteps: {
          uploading: { status: "completed" },
          extracting: { status: "completed" },
          embedding: { status: "failed", error: "Document ingestion failed. Please try again." },
          metadata: { status: "pending" },
          relations: { status: "pending" },
        },
      }),
    );
  });

  describe("ingestDocumentExtractStage & ingestDocumentFinalizeStage", () => {
    const sampleDoc = {
      id: "doc-s1",
      kbId: "kb-1",
      userId: "user-1",
      name: "doc.pdf",
      s3Key: "kb/doc.pdf",
      mimeType: "application/pdf",
    };
    const stageOutput = {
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

    it("returns a deleted no-op when document is missing in extract stage", async () => {
      dbMock.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      });

      await expect(
        ingestDocumentExtractStage("missing-doc", "user-1"),
      ).resolves.toEqual({ ok: true, value: { deleted: true } });
    });

    it("runs extract stage cleanly and handles failures via handleIngestFailure", async () => {
      const chainableUpdate = {
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(undefined),
      };
      dbMock.update.mockReturnValue(chainableUpdate);
      dbMock.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([sampleDoc]),
      });
      s3ClientMock.send.mockResolvedValue({
        Body: createMockS3Body(new Uint8Array([1, 2])),
      });
      runExtractAndEmbedStageMock.mockImplementationOnce(
        async (_doc, _buf, _uid, _kbName, onStepChange) => {
          onStepChange?.("embedding");
          return stageOutput;
        },
      );

      await expect(
        ingestDocumentExtractStage("doc-s1", "user-1"),
      ).resolves.toEqual({ ok: true, value: stageOutput });

      // Failure path with default options
      dbMock.select
        .mockReturnValueOnce({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockResolvedValue([sampleDoc]),
        })
        .mockReturnValue({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue([]),
        });
      runExtractAndEmbedStageMock.mockRejectedValueOnce(new Error("S3 boom"));
      isRateLimitErrorMock.mockReturnValue(false);

      await expect(
        ingestDocumentExtractStage("doc-s1", "user-1"),
      ).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });
    });

    it("skips finalize stage when doc was deleted and runs finalize + error handling when present", async () => {
      // Missing doc -> cleans Qdrant points, OCR sidecar, syncs KB status, returns { deleted: true }
      dbMock.select
        .mockReturnValueOnce({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockResolvedValue([]),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue([]),
        });
      const chainableDeleteSyncUpdate = {
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(undefined),
      };
      dbMock.update.mockReturnValue(chainableDeleteSyncUpdate);
      deletePointsByDocumentIdMock.mockRejectedValueOnce(new Error("Qdrant down"));
      deleteObjectMock.mockRejectedValueOnce("non-error sidecar failure");
      await expect(
        ingestDocumentFinalizeStage("doc-gone", "user-1", stageOutput, {
          kbId: "kb-1",
          s3Key: "kb/doc.pdf",
        }),
      ).resolves.toEqual({ ok: true, value: { deleted: true } });
      expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-gone");
      expect(deleteObjectMock).toHaveBeenCalledWith("kb/doc.pdf.extracted.md");
      expect(runMetadataAndFinalizeStageMock).not.toHaveBeenCalled();

      // Missing doc with non-Error Qdrant failure and Error sidecar failure (no kbId/options.s3Key)
      dbMock.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      });
      deletePointsByDocumentIdMock.mockRejectedValueOnce("qdrant string");
      deleteObjectMock.mockRejectedValueOnce(new Error("S3 sidecar fail"));
      await expect(
        ingestDocumentFinalizeStage("doc-gone-2", "user-1", {
          ...stageOutput,
          s3Key: "kb/doc2.pdf",
        }),
      ).resolves.toEqual({ ok: true, value: { deleted: true } });
      expect(deleteObjectMock).toHaveBeenCalledWith("kb/doc2.pdf.extracted.md");

      // Missing doc with neither options.s3Key nor stage.s3Key skips sidecar deletion
      dbMock.select.mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      });
      deletePointsByDocumentIdMock.mockResolvedValueOnce(undefined);
      await expect(
        ingestDocumentFinalizeStage("doc-gone-3", "user-1", stageOutput),
      ).resolves.toEqual({ ok: true, value: { deleted: true } });
      expect(deleteObjectMock).toHaveBeenCalledTimes(2);

      // Success path
      const chainableUpdate = {
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(undefined),
      };
      dbMock.update.mockReturnValue(chainableUpdate);
      dbMock.select
        .mockReturnValueOnce({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockResolvedValue([sampleDoc]),
        })
        .mockReturnValue({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue([]),
        });
      runMetadataAndFinalizeStageMock.mockImplementationOnce(
        async (_doc, _stage, _uid, onStepChange) => {
          onStepChange?.("relations");
          return { chunkCount: 2, tokenCount: 10 };
        },
      );
      await expect(
        ingestDocumentFinalizeStage("doc-s1", "user-1", stageOutput),
      ).resolves.toEqual({ ok: true, value: { deleted: false } });
      expect(runMetadataAndFinalizeStageMock).toHaveBeenCalledOnce();

      // Failure path
      dbMock.select
        .mockReturnValueOnce({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockResolvedValue([sampleDoc]),
        })
        .mockReturnValue({
          from: vi.fn().mockReturnThis(),
          where: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue([]),
        });
      runMetadataAndFinalizeStageMock.mockRejectedValueOnce(
        new Error("Finalize boom"),
      );
      isRateLimitErrorMock.mockReturnValue(false);
      await expect(
        ingestDocumentFinalizeStage("doc-s1", "user-1", stageOutput),
      ).resolves.toMatchObject({ ok: false, error: { kind: "retryable" } });
    });
  });
});
