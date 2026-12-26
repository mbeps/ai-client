// ── env must be mocked before any module that reads it ──────────────────────
const mockEnv = vi.hoisted(() => ({
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "test-secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  S3_ENDPOINT: "http://localhost:9000",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY: "test",
  S3_SECRET_KEY: "test",
  S3_BUCKET: "test-bucket",
  POSTMARK_SERVER_TOKEN: "test-token",
  POSTMARK_FROM_EMAIL: "noreply@example.com",
  NODE_ENV: "test",
  MAX_DOCUMENT_CHARS: 500000,
  RAG_MODE: "hybrid" as "hybrid" | "vector" | "file_read",
  KB_OCR_ENABLED: false,
  KB_OCR_PAGES_PER_BATCH: 5,
}));

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

// Drizzle awaits terminate at `.where(...)` for selects and updates.
const chainable = vi.hoisted(() => {
  const selectChain = {} as Record<string, ReturnType<typeof vi.fn>>;
  selectChain.from = vi.fn().mockImplementation(() => selectChain);
  selectChain.where = vi.fn();

  const updateChain = {} as Record<string, ReturnType<typeof vi.fn>>;
  updateChain.returning = vi.fn().mockResolvedValue([{ id: "doc-1" }]);
  updateChain.set = vi.fn().mockImplementation(() => updateChain);
  updateChain.where = vi.fn().mockImplementation(() =>
    Object.assign(Promise.resolve(undefined), {
      returning: updateChain.returning,
    }),
  );

  return {
    select: vi.fn().mockImplementation(() => selectChain),
    update: vi.fn().mockImplementation(() => updateChain),
    where: selectChain.where,
    set: updateChain.set,
    updateWhere: updateChain.where,
    updateReturning: updateChain.returning,
  };
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/rag/extract-text-server", () => ({
  MAX_DOCUMENT_CHARS_LIMIT: 100,
  extractTextFromBuffer: vi.fn(),
}));

const mockExtractTextWithOcr = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/extract-text-with-ocr", () => ({
  extractTextWithOcr: mockExtractTextWithOcr,
}));

const mockDownloadObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: mockDownloadObject,
}));

const mockUploadObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/upload-object", () => ({
  uploadObject: mockUploadObject,
}));

const mockIsUserStorageFull = vi.hoisted(() =>
  vi.fn().mockResolvedValue(false),
);
vi.mock("@/lib/storage/storage-quota", () => ({
  isUserStorageFull: mockIsUserStorageFull,
}));

const mockDeleteObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: mockDeleteObject,
}));

vi.mock("@/lib/rag/chunk-text", () => ({
  chunkText: vi.fn(),
}));

vi.mock("@/lib/rag/embed-documents", () => ({
  embedDocuments: vi.fn(),
}));

const deletePointsByDocumentIdMock = vi.hoisted(() => vi.fn());
const upsertChunkPointsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({ deletePointsByDocumentId: deletePointsByDocumentIdMock }));
vi.mock("@/lib/rag/qdrant/upsert-chunk-points", () => ({ upsertChunkPoints: upsertChunkPointsMock }));

const extractDocumentMetadataMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/extract-document-metadata", () => ({
  extractDocumentMetadata: extractDocumentMetadataMock,
  buildDeterministicToc: vi.fn(() => []),
  inferDocumentType: vi.fn(() => "general"),
  sampleChunksText: vi.fn((chunks: string[]) =>
    chunks.map((c, i) => `[Chunk ${i}]\n${c}\n\n`).join(""),
  ),
}));

const generateDocumentRelationsMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/generate-document-relations", () => ({
  generateDocumentRelations: generateDocumentRelationsMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { chunkText } from "@/lib/rag/chunk-text";
import { embedDocuments } from "@/lib/rag/embed-documents";
import { extractDocumentMetadata } from "@/lib/rag/extract-document-metadata";
import { extractTextFromBuffer } from "@/lib/rag/extract-text-server";
import { generateDocumentRelations } from "@/lib/rag/generate-document-relations";
import { buildDeterministicToc } from "@/lib/rag/extract-document-metadata";
import {
  runExtractAndEmbedStage,
  runMetadataAndFinalizeStage,
} from "@/lib/rag/ingest-pipeline";
import type { KbIngestStepId } from "@/types/knowledgebase/kb-ingest-steps";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";

async function ingestDocumentPipeline(
  doc: KbDocumentRow,
  buffer: Buffer,
  userId: string,
  providedKbName?: string,
  onStepChange?: (step: KbIngestStepId) => void,
): Promise<{ chunkCount: number; tokenCount: number }> {
  const stage = await runExtractAndEmbedStage(
    doc,
    buffer,
    userId,
    providedKbName,
    onStepChange,
  );
  if (stage.deleted) {
    return { chunkCount: 0, tokenCount: 0 };
  }
  return runMetadataAndFinalizeStage(doc, stage, userId, onStepChange);
}

function makeDoc(_overrides: Partial<KbDocumentRow> = {}): KbDocumentRow {
  return {
    id: "doc-1",
    kbId: "kb-1",
    userId: "user-1",
    name: "test.pdf",
    mimeType: "application/pdf",
    size: 1024,
    s3Key: "kb/kb-1/doc-1/test.pdf",
    status: "processing",
    statusMessage: null,
    chunkCount: 0,
    tokenCount: 0,
    truncated: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ..._overrides,
  } as KbDocumentRow;
}

describe("ingestDocumentPipeline (Qdrant)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "hybrid";
    mockEnv.KB_OCR_ENABLED = false;
    mockIsUserStorageFull.mockResolvedValue(false);
    mockDeleteObject.mockResolvedValue(undefined);
    mockUploadObject.mockResolvedValue(undefined);
    chainable.where.mockResolvedValue([{ id: "doc-1" }]);
    extractDocumentMetadataMock.mockResolvedValue({
      documentType: "general",
      summary: "Default summary",
      keyEntities: ["Entity1"],
      tableOfContents: [
        { title: "Section 1", chunkStartIndex: 0, chunkEndIndex: 0 },
      ],
    });
    generateDocumentRelationsMock.mockResolvedValue(0);
  });

  it("deletes old points in Qdrant and upserts new points with expected fields", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("some text");
    vi.mocked(chunkText).mockReturnValue(["chunk-a", "chunk-b"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1], [0.2]]);

    // doc check returns doc; kb check returns kb
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    const result = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-1");
    expect(upsertChunkPointsMock).toHaveBeenCalledTimes(1);
    expect(upsertChunkPointsMock).toHaveBeenCalledWith(
      1,
      expect.arrayContaining([
        expect.objectContaining({
          vector: [0.1],
          payload: expect.objectContaining({
            content: "chunk-a",
            kbId: "kb-1",
            documentId: "doc-1",
            chunkIndex: 0,
            documentName: "test.pdf",
            kbName: "My KB",
            s3Key: "kb/kb-1/doc-1/test.pdf",
          }),
        }),
      ]),
    );

    expect(result).toEqual({
      chunkCount: 2,
      tokenCount: Math.round(("chunk-a" + "chunk-b").length / 4),
    });
  });

  it("propagates error when upsertChunkPoints fails", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("some text");
    vi.mocked(chunkText).mockReturnValue(["chunk-a"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    upsertChunkPointsMock.mockRejectedValueOnce(new Error("Qdrant upsert failed"));

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1"),
    ).rejects.toThrow("Qdrant upsert failed");
  });

  it("marks the document ready with counts on final update", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["hello"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.5]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const setArg = chainable.set.mock.calls.at(-1)![0];
    expect(setArg).toMatchObject({
      status: "ready",
      statusMessage: null,
      chunkCount: 1,
      truncated: false,
      documentType: "general",
      summary: "Default summary",
      keyEntities: ["Entity1"],
      tableOfContents: [
        { title: "Section 1", chunkStartIndex: 0, chunkEndIndex: 0 },
      ],
    });
    expect(extractDocumentMetadataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: "test.pdf",
        chunkCount: 1,
        metadataSample: "[Chunk 0]\nhello\n\n",
        userId: "user-1",
      }),
    );
    expect(generateDocumentRelationsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        doc: {
          id: "doc-1",
          kbId: "kb-1",
          name: "test.pdf",
          documentType: "general",
          summary: "Default summary",
          keyEntities: ["Entity1"],
        },
        userId: "user-1",
      }),
    );
  });

  it("throws RagExtractionEmptyError when extraction is empty", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("   ");

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1"),
    ).rejects.toThrow(RagExtractionEmptyError);
  });

  it("sets truncated=true when extracted text reaches the limit", async () => {
    const longText = "a".repeat(100);
    vi.mocked(extractTextFromBuffer).mockResolvedValue(longText);
    vi.mocked(chunkText).mockReturnValue([longText]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const setArg = chainable.set.mock.calls.at(-1)![0];
    expect(setArg.truncated).toBe(true);
    expect(setArg.statusMessage).toContain("truncated");
  });

  it("sets truncated=false for short extractions", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("short");
    vi.mocked(chunkText).mockReturnValue(["short"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const setArg = chainable.set.mock.calls.at(-1)![0];
    expect(setArg.truncated).toBe(false);
    expect(setArg.statusMessage).toBeNull();
  });

  it("handles whitespace-only chunks when computing deterministic summary", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("some text");
    vi.mocked(chunkText).mockReturnValue(["   "]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);
    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");
    expect(extractDocumentMetadataMock).toHaveBeenCalledWith(
      expect.objectContaining({ deterministicSummary: "" }),
    );
  });

  it("handles document deleted concurrently before chunk persistence gracefully", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("some text");
    vi.mocked(chunkText).mockReturnValue(["chunk-a"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);

    // doc check returns empty array (doc was deleted)
    chainable.where.mockResolvedValueOnce([]);

    const result = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(result).toEqual({ chunkCount: 0, tokenCount: 0 });
    expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-1");
    expect(upsertChunkPointsMock).not.toHaveBeenCalled();
    expect(generateDocumentRelationsMock).not.toHaveBeenCalled();
  });

  it("uses providedKbName directly without DB lookup when provided", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("sample text");
    vi.mocked(chunkText).mockReturnValue(["sample text"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);

    chainable.where.mockResolvedValueOnce([{ id: "doc-1" }]);

    await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
      "Explicit KB Name",
    );

    expect(upsertChunkPointsMock).toHaveBeenCalledWith(
      2,
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({ kbName: "Explicit KB Name" }),
        }),
      ]),
    );
  });

  it("falls back to empty string when kb row is not found in db", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("sample text");
    vi.mocked(chunkText).mockReturnValue(["sample text"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([]); // kb row not found

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    expect(upsertChunkPointsMock).toHaveBeenCalledWith(
      2,
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({ kbName: "" }),
        }),
      ]),
    );
  });

  it("skips upsertChunkPoints if dimensions is 0 or embeddings empty", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("sample text");
    vi.mocked(chunkText).mockReturnValue(["sample text"]);
    vi.mocked(embedDocuments).mockResolvedValue([]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-1");
    expect(upsertChunkPointsMock).not.toHaveBeenCalled();
  });

  it("tracks step transitions and notifies onStepChange through all pipeline stages", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["hello"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.5]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    const stepsObserved: string[] = [];
    await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
      undefined,
      (step) => stepsObserved.push(step),
    );

    expect(stepsObserved).toEqual([
      "extracting",
      "embedding",
      "metadata",
      "relations",
    ]);

    expect(chainable.set.mock.calls.map((c) => c[0].ingestSteps)).toEqual([
      {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "loading" },
        metadata: { status: "pending" },
        relations: { status: "pending" },
      },
      {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "completed" },
        metadata: { status: "pending" },
        relations: { status: "pending" },
      },
      {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "completed" },
        metadata: { status: "loading" },
        relations: { status: "pending" },
      },
      {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "completed" },
        metadata: { status: "completed" },
        relations: { status: "loading" },
      },
      {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "completed" },
        metadata: { status: "completed" },
        relations: { status: "completed" },
      },
    ]);
  });

  it("marks metadata or relations step as failed when fallback/error callbacks fire while keeping doc ready", async () => {
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["hello"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.5]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    extractDocumentMetadataMock.mockImplementationOnce(async ({ onFallback }) => {
      onFallback?.("No chat model configured");
      return {
        documentType: "general",
        summary: "Fallback",
        keyEntities: [],
        tableOfContents: [],
      };
    });

    generateDocumentRelationsMock.mockImplementationOnce(async ({ onError }) => {
      onError?.("Relation LLM timeout");
      return 0;
    });

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const finalUpdate = chainable.set.mock.calls.at(-1)![0];
    expect(finalUpdate.status).toBe("ready");
    expect(finalUpdate.ingestSteps).toEqual({
      uploading: { status: "completed" },
      extracting: { status: "completed" },
      embedding: { status: "completed" },
      metadata: { status: "failed", error: "No chat model configured" },
      relations: { status: "failed", error: "Relation LLM timeout" },
    });
  });

  it("skips metadata and relations in vector mode while embedding and upserting to Qdrant", async () => {
    mockEnv.RAG_MODE = "vector";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("vector text");
    vi.mocked(chunkText).mockReturnValue(["vector-chunk"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.3, 0.4]]);

    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "Vector KB" }]);

    const stepsObserved: string[] = [];
    const result = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
      undefined,
      (step) => stepsObserved.push(step),
    );

    expect(result).toEqual({
      chunkCount: 1,
      tokenCount: Math.round("vector-chunk".length / 4),
    });
    expect(stepsObserved).toEqual(["extracting", "embedding"]);
    expect(embedDocuments).toHaveBeenCalledWith(["vector-chunk"], "user-1");
    expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-1");
    expect(upsertChunkPointsMock).toHaveBeenCalledTimes(1);
    expect(extractDocumentMetadataMock).not.toHaveBeenCalled();
    expect(generateDocumentRelationsMock).not.toHaveBeenCalled();

    const finalUpdate = chainable.set.mock.calls.at(-1)![0];
    expect(finalUpdate).toMatchObject({
      status: "ready",
      ingestSteps: {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "completed" },
        metadata: { status: "pending" },
        relations: { status: "pending" },
      },
    });
  });

  it("skips embedding and Qdrant in file_read mode while generating metadata and relations", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("file read text");
    vi.mocked(chunkText).mockReturnValue(["chunk-1", "chunk-2"]);

    chainable.where.mockResolvedValueOnce([{ id: "doc-1" }]);

    const stepsObserved: string[] = [];
    const result = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
      undefined,
      (step) => stepsObserved.push(step),
    );

    expect(result).toEqual({
      chunkCount: 2,
      tokenCount:
        Math.round("chunk-1".length / 4) + Math.round("chunk-2".length / 4),
    });
    expect(stepsObserved).toEqual(["extracting", "metadata", "relations"]);
    expect(embedDocuments).not.toHaveBeenCalled();
    expect(deletePointsByDocumentIdMock).not.toHaveBeenCalled();
    expect(upsertChunkPointsMock).not.toHaveBeenCalled();
    expect(extractDocumentMetadataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        documentName: "test.pdf",
        chunkCount: 2,
        metadataSample: "[Chunk 0]\nchunk-1\n\n[Chunk 1]\nchunk-2\n\n",
        userId: "user-1",
      }),
    );
    expect(generateDocumentRelationsMock).toHaveBeenCalledTimes(1);

    const finalUpdate = chainable.set.mock.calls.at(-1)![0];
    expect(finalUpdate).toMatchObject({
      status: "ready",
      documentType: "general",
      summary: "Default summary",
      keyEntities: ["Entity1"],
      ingestSteps: {
        uploading: { status: "completed" },
        extracting: { status: "completed" },
        embedding: { status: "pending" },
        metadata: { status: "completed" },
        relations: { status: "completed" },
      },
    });
  });

  it("handles concurrent document deletion in file_read mode without touching Qdrant or LLM", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("some text");
    vi.mocked(chunkText).mockReturnValue(["chunk-a"]);

    chainable.where.mockResolvedValueOnce([]);

    const result = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(result).toEqual({ chunkCount: 0, tokenCount: 0 });
    expect(embedDocuments).not.toHaveBeenCalled();
    expect(deletePointsByDocumentIdMock).not.toHaveBeenCalled();
    expect(upsertChunkPointsMock).not.toHaveBeenCalled();
    expect(extractDocumentMetadataMock).not.toHaveBeenCalled();
    expect(generateDocumentRelationsMock).not.toHaveBeenCalled();
  });

  it("truncates long TOC titles and evenly samples head-to-tail when TOC exceeds 64 entries", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("long doc");
    vi.mocked(chunkText).mockReturnValue(["chunk-0"]);
    vi.mocked(buildDeterministicToc).mockReturnValueOnce(
      Array.from({ length: 70 }, (_, i) => ({
        title:
          i === 0 ? `Section ${i}` : `Section ${i} ${"x".repeat(140)}`,
        chunkStartIndex: i,
        chunkEndIndex: i,
      })),
    );

    chainable.where.mockResolvedValue([{ id: "doc-1" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const callArg = extractDocumentMetadataMock.mock.calls.at(-1)?.[0];
    expect(callArg.deterministicToc).toHaveLength(64);
    expect(callArg.deterministicToc[0].title.length).toBeLessThanOrEqual(120);
    expect(callArg.deterministicToc[0].title).toContain("Section 0");
    expect(callArg.deterministicToc[63].title).toContain("Section 69");
  });

  it("records metadata/relations errors in file_read mode while keeping embedding pending", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["hello"]);

    chainable.where.mockResolvedValueOnce([{ id: "doc-1" }]);

    extractDocumentMetadataMock.mockImplementationOnce(async ({ onFallback }) => {
      onFallback?.("No chat model configured");
      return {
        documentType: "general",
        summary: "Fallback",
        keyEntities: [],
        tableOfContents: [],
      };
    });

    generateDocumentRelationsMock.mockImplementationOnce(async ({ onError }) => {
      onError?.("Relation LLM timeout");
      return 0;
    });

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const finalUpdate = chainable.set.mock.calls.at(-1)![0];
    expect(finalUpdate.status).toBe("ready");
    expect(finalUpdate.ingestSteps).toEqual({
      uploading: { status: "completed" },
      extracting: { status: "completed" },
      embedding: { status: "pending" },
      metadata: { status: "failed", error: "No chat model configured" },
      relations: { status: "failed", error: "Relation LLM timeout" },
    });
  });

  it("preserves existing document metadata when reindexing in vector mode", async () => {
    mockEnv.RAG_MODE = "vector";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("vector text");
    vi.mocked(chunkText).mockReturnValue(["chunk-1"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);
    chainable.where.mockResolvedValueOnce([{ id: "doc-1" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    const finalUpdate = chainable.set.mock.calls.at(-1)![0];
    expect(finalUpdate.status).toBe("ready");
    expect(finalUpdate).not.toHaveProperty("documentType");
    expect(finalUpdate).not.toHaveProperty("summary");
    expect(finalUpdate).not.toHaveProperty("keyEntities");
    expect(finalUpdate).not.toHaveProperty("tableOfContents");
  });

  it("persists extracted metadata before calling generateDocumentRelations in file_read mode", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["hello"]);
    chainable.where.mockResolvedValueOnce([{ id: "doc-1" }]);

    extractDocumentMetadataMock.mockResolvedValueOnce({
      documentType: "policy",
      summary: "Policy summary",
      keyEntities: ["IAM"],
      tableOfContents: [],
    });

    let metadataPersistedBeforeRelations = false;
    generateDocumentRelationsMock.mockImplementationOnce(async () => {
      metadataPersistedBeforeRelations = chainable.set.mock.calls.some(
        ([arg]) =>
          arg.documentType === "policy" && arg.summary === "Policy summary",
      );
      return 1;
    });

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");

    expect(metadataPersistedBeforeRelations).toBe(true);
  });

  it("cleans up Qdrant points and returns zero counts if final ready update returns []", async () => {
    mockEnv.RAG_MODE = "hybrid";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["chunk-1"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);
    chainable.where.mockResolvedValue([{ id: "doc-1" }]);
    chainable.updateReturning.mockResolvedValueOnce([]);
    deletePointsByDocumentIdMock.mockResolvedValue(undefined);

    const res = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(res).toEqual({ chunkCount: 0, tokenCount: 0 });
    expect(deletePointsByDocumentIdMock).toHaveBeenCalledTimes(2);
  });

  it("swallows Qdrant cleanup errors when final ready update returns []", async () => {
    mockEnv.RAG_MODE = "hybrid";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["chunk-1"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);
    chainable.where.mockResolvedValue([{ id: "doc-1" }]);
    chainable.updateReturning.mockResolvedValueOnce([]);
    deletePointsByDocumentIdMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Qdrant down"));

    const res = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(res).toEqual({ chunkCount: 0, tokenCount: 0 });

    chainable.updateReturning.mockResolvedValueOnce([]);
    deletePointsByDocumentIdMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce("String qdrant error");

    const res2 = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(res2).toEqual({ chunkCount: 0, tokenCount: 0 });
  });

  it("skips Qdrant cleanup in file_read mode when final ready update returns []", async () => {
    mockEnv.RAG_MODE = "file_read";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["chunk-1"]);
    chainable.where.mockResolvedValue([{ id: "doc-1" }]);
    chainable.updateReturning.mockResolvedValueOnce([]);

    const res = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(res).toEqual({ chunkCount: 0, tokenCount: 0 });
    expect(deletePointsByDocumentIdMock).not.toHaveBeenCalled();
  });

  it("skips OCR when KB_OCR_ENABLED is false or PDF has sufficient embedded text", async () => {
    mockEnv.KB_OCR_ENABLED = false;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("   ");

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1"),
    ).rejects.toThrow(RagExtractionEmptyError);
    expect(mockExtractTextWithOcr).not.toHaveBeenCalled();

    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("a".repeat(120));
    vi.mocked(chunkText).mockReturnValue(["a".repeat(120)]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("x"), "user-1");
    expect(mockExtractTextWithOcr).not.toHaveBeenCalled();
  });

  it("runs OCR and caches .extracted.md sidecar for sparse/empty PDFs when enabled", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue(
      "Scanned by CamScanner",
    );
    mockDownloadObject.mockRejectedValueOnce(
      Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }),
    );
    mockExtractTextWithOcr.mockResolvedValueOnce("Recovered OCR markdown");
    vi.mocked(chunkText).mockReturnValue(["Recovered OCR markdown"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.2]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1");

    expect(mockExtractTextWithOcr).toHaveBeenCalledWith({
      buffer: Buffer.from("pdf"),
      documentName: "test.pdf",
      userId: "user-1",
    });
    expect(mockUploadObject).toHaveBeenCalledWith(
      "kb/kb-1/doc-1/test.pdf.extracted.md",
      Buffer.from("Recovered OCR markdown", "utf-8"),
      "text/markdown",
    );
  });

  it("skips OCR sidecar caching when the user's storage is full", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("");
    mockDownloadObject.mockRejectedValueOnce(
      Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }),
    );
    mockExtractTextWithOcr.mockResolvedValueOnce("Recovered OCR markdown");
    mockIsUserStorageFull.mockResolvedValueOnce(true);
    vi.mocked(chunkText).mockReturnValue(["Recovered OCR markdown"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.2]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1");

    expect(mockIsUserStorageFull).toHaveBeenCalledWith("user-1");
    expect(mockUploadObject).not.toHaveBeenCalled();
  });

  it("reuses existing .extracted.md sidecar without re-running OCR", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("");
    mockDownloadObject.mockResolvedValueOnce(
      Buffer.from("Cached OCR markdown", "utf-8"),
    );
    vi.mocked(chunkText).mockReturnValue(["Cached OCR markdown"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.3]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1");

    expect(mockExtractTextWithOcr).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
    expect(chunkText).toHaveBeenCalledWith("Cached OCR markdown");
  });

  it("rethrows non-404 S3 errors instead of running OCR unnecessarily", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("");
    mockDownloadObject.mockRejectedValueOnce(new Error("S3 outage"));

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1"),
    ).rejects.toThrow("S3 outage");
    expect(mockExtractTextWithOcr).not.toHaveBeenCalled();
  });

  it("continues ingestion when caching the OCR sidecar fails with Error or non-Error", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("");
    vi.mocked(chunkText).mockReturnValue(["Recovered OCR markdown"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.2]]);

    mockDownloadObject.mockRejectedValueOnce(
      Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }),
    );
    mockExtractTextWithOcr.mockResolvedValueOnce("Recovered OCR markdown");
    mockUploadObject.mockRejectedValueOnce(new Error("Upload failed"));
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1"),
    ).resolves.toEqual({ chunkCount: 1, tokenCount: 6 });

    mockDownloadObject.mockRejectedValueOnce(
      Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }),
    );
    mockExtractTextWithOcr.mockResolvedValueOnce("Recovered OCR markdown");
    mockUploadObject.mockRejectedValueOnce("String upload error");
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await expect(
      ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1"),
    ).resolves.toEqual({ chunkCount: 1, tokenCount: 6 });
  });

  it("ignores an empty cached sidecar and falls back to OCR", async () => {
    mockEnv.KB_OCR_ENABLED = true;
    vi.mocked(extractTextFromBuffer).mockResolvedValue("");
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("   ", "utf-8"));
    mockExtractTextWithOcr.mockResolvedValueOnce("Recovered OCR markdown");
    vi.mocked(chunkText).mockReturnValue(["Recovered OCR markdown"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.2]]);
    chainable.where
      .mockResolvedValueOnce([{ id: "doc-1" }])
      .mockResolvedValueOnce([{ name: "My KB" }]);

    await ingestDocumentPipeline(makeDoc(), Buffer.from("pdf"), "user-1");

    expect(mockExtractTextWithOcr).toHaveBeenCalledTimes(1);
    expect(mockUploadObject).toHaveBeenCalledTimes(1);
  });

  it("logs non-Error sidecar cleanup failures on concurrent delete", async () => {
    mockEnv.RAG_MODE = "hybrid";
    vi.mocked(extractTextFromBuffer).mockResolvedValue("hello world");
    vi.mocked(chunkText).mockReturnValue(["chunk-1"]);
    vi.mocked(embedDocuments).mockResolvedValue([[0.1, 0.2]]);
    chainable.where.mockResolvedValueOnce([]);
    mockDeleteObject.mockRejectedValueOnce("String sidecar error");

    const res = await ingestDocumentPipeline(
      makeDoc(),
      Buffer.from("x"),
      "user-1",
    );

    expect(res).toEqual({ chunkCount: 0, tokenCount: 0 });
    expect(mockDeleteObject).toHaveBeenCalledWith(
      "kb/kb-1/doc-1/test.pdf.extracted.md",
    );
  });
});
