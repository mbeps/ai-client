import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  KB_OCR_ENABLED: false,
}));

vi.mock("@/config/env", () => ({ env: mockEnv }));

const mockDownloadObject = vi.hoisted(() => vi.fn());
const mockExtractTextFromBuffer = vi.hoisted(() => vi.fn());
const mockChunkText = vi.hoisted(() => vi.fn());

vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: mockDownloadObject,
}));

vi.mock("@/lib/rag/extract-text-server", () => ({
  extractTextFromBuffer: mockExtractTextFromBuffer,
}));

vi.mock("@/lib/rag/chunk-text", () => ({
  chunkText: mockChunkText,
}));

import { KB_CONFIG } from "@/config/knowledgebase";
import { readS3DocumentChunksByRange } from "@/lib/rag/read-s3-document-chunks";

describe("readS3DocumentChunksByRange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.KB_OCR_ENABLED = false;
  });

  const baseParams = {
    documentId: "doc-1",
    documentName: "Guide.md",
    mimeType: "text/markdown",
    s3Key: "uploads/guide.md",
    kbId: "kb-1",
  };

  it("downloads from S3, extracts text, chunks, and returns all chunks when range omitted", async () => {
    const buffer = Buffer.from("chunk0\nchunk1\nchunk2");
    mockDownloadObject.mockResolvedValueOnce(buffer);
    mockExtractTextFromBuffer.mockResolvedValueOnce("chunk0\nchunk1\nchunk2");
    mockChunkText.mockReturnValueOnce(["chunk0", "chunk1", "chunk2"]);

    const result = await readS3DocumentChunksByRange(baseParams);

    expect(mockDownloadObject).toHaveBeenCalledWith("uploads/guide.md", {
      maxBytes: KB_CONFIG.MAX_FILE_SIZE_BYTES,
    });
    expect(mockExtractTextFromBuffer).toHaveBeenCalledWith(
      buffer,
      "text/markdown",
    );
    expect(mockChunkText).toHaveBeenCalledWith("chunk0\nchunk1\nchunk2");
    expect(result).toEqual([
      {
        id: "doc-1:0",
        content: "chunk0",
        documentId: "doc-1",
        documentName: "Guide.md",
        s3Key: "uploads/guide.md",
        chunkIndex: 0,
        kbId: "kb-1",
      },
      {
        id: "doc-1:1",
        content: "chunk1",
        documentId: "doc-1",
        documentName: "Guide.md",
        s3Key: "uploads/guide.md",
        chunkIndex: 1,
        kbId: "kb-1",
      },
      {
        id: "doc-1:2",
        content: "chunk2",
        documentId: "doc-1",
        documentName: "Guide.md",
        s3Key: "uploads/guide.md",
        chunkIndex: 2,
        kbId: "kb-1",
      },
    ]);
  });

  it("slices inclusive [startIndex, endIndex] and clamps out-of-bounds indices", async () => {
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("text"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("text");
    mockChunkText.mockReturnValueOnce(["c0", "c1", "c2", "c3"]);

    const result = await readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: -2,
      endIndex: 10,
    });

    expect(result.map((r) => r.chunkIndex)).toEqual([0, 1, 2, 3]);

    const cache = new Map<string, string[]>([["doc-1", ["c0", "c1", "c2", "c3"]]]);
    const sliced = await readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 1,
      endIndex: 2,
      cache,
    });

    expect(sliced.map((r) => r.content)).toEqual(["c1", "c2"]);
  });

  it("returns empty array when chunks are empty or startIndex exceeds endIndex", async () => {
    mockDownloadObject.mockResolvedValueOnce(Buffer.from(""));
    mockExtractTextFromBuffer.mockResolvedValueOnce("");
    mockChunkText.mockReturnValueOnce([]);

    const emptyResult = await readS3DocumentChunksByRange(baseParams);
    expect(emptyResult).toEqual([]);

    const cache = new Map<string, string[]>([["doc-1", ["c0", "c1"]]]);
    const invertedRange = await readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 3,
      endIndex: 1,
      cache,
    });
    expect(invertedRange).toEqual([]);
  });

  it("reuses per-turn cache for repeated reads of the same documentId", async () => {
    const cache = new Map<string, string[]>();
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("c0 c1 c2"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("c0 c1 c2");
    mockChunkText.mockReturnValueOnce(["c0", "c1", "c2"]);

    const first = await readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 0,
      endIndex: 0,
      cache,
    });
    const second = await readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 1,
      endIndex: 2,
      cache,
    });

    expect(mockDownloadObject).toHaveBeenCalledTimes(1);
    expect(mockExtractTextFromBuffer).toHaveBeenCalledTimes(1);
    expect(mockChunkText).toHaveBeenCalledTimes(1);
    expect(first.map((r) => r.content)).toEqual(["c0"]);
    expect(second.map((r) => r.content)).toEqual(["c1", "c2"]);
  });

  it("propagates errors when S3 download fails (e.g., empty S3 body)", async () => {
    mockDownloadObject.mockRejectedValueOnce(
      new Error('Empty body for key "uploads/guide.md"'),
    );

    await expect(readS3DocumentChunksByRange(baseParams)).rejects.toThrow(
      'Empty body for key "uploads/guide.md"',
    );
  });

  it("coalesces concurrent S3 reads via inFlight map and cleans up on error", async () => {
    const cache = new Map<string, string[]>();
    const inFlight = new Map<string, Promise<string[]>>();
    let resolveDownload!: (buf: Buffer) => void;
    mockDownloadObject.mockImplementationOnce(
      () =>
        new Promise<Buffer>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    mockExtractTextFromBuffer.mockResolvedValueOnce("c0 c1");
    mockChunkText.mockReturnValueOnce(["c0", "c1"]);

    const p1 = readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 0,
      endIndex: 0,
      cache,
      inFlight,
    });
    const p2 = readS3DocumentChunksByRange({
      ...baseParams,
      startIndex: 1,
      endIndex: 1,
      cache,
      inFlight,
    });

    resolveDownload(Buffer.from("c0 c1"));
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(mockDownloadObject).toHaveBeenCalledTimes(1);
    expect(r1.map((r) => r.content)).toEqual(["c0"]);
    expect(r2.map((r) => r.content)).toEqual(["c1"]);
    expect(inFlight.size).toBe(0);

    // Error cleans up inFlight
    mockDownloadObject.mockRejectedValueOnce(new Error("S3 error"));
    const emptyCache = new Map<string, string[]>();
    await expect(
      readS3DocumentChunksByRange({
        ...baseParams,
        cache: emptyCache,
        inFlight,
      }),
    ).rejects.toThrow("S3 error");
    expect(inFlight.size).toBe(0);
  });

  it("falls back to .extracted.md sidecar only when KB_OCR_ENABLED is true and PDF text is empty", async () => {
    const pdfParams = {
      ...baseParams,
      mimeType: "application/pdf",
      s3Key: "uploads/scan.pdf",
    };

    mockEnv.KB_OCR_ENABLED = false;
    mockDownloadObject.mockResolvedValueOnce(Buffer.from("pdf"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("");
    mockChunkText.mockReturnValueOnce([]);
    await readS3DocumentChunksByRange(pdfParams);
    expect(mockDownloadObject).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    mockEnv.KB_OCR_ENABLED = true;
    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockResolvedValueOnce(Buffer.from("OCR text", "utf-8"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("");
    mockChunkText.mockReturnValueOnce(["OCR text"]);

    const result = await readS3DocumentChunksByRange(pdfParams);
    expect(mockDownloadObject).toHaveBeenNthCalledWith(
      2,
      "uploads/scan.pdf.extracted.md",
      { maxBytes: KB_CONFIG.MAX_FILE_SIZE_BYTES },
    );
    expect(result.map((c) => c.content)).toEqual(["OCR text"]);
  });

  it("rethrows non-404 errors when reading sidecar and ignores NoSuchKey", async () => {
    const pdfParams = {
      ...baseParams,
      mimeType: "application/pdf",
      s3Key: "uploads/scan.pdf",
    };
    mockEnv.KB_OCR_ENABLED = true;

    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockRejectedValueOnce(
        Object.assign(new Error("Missing"), { name: "NoSuchKey" }),
      );
    mockExtractTextFromBuffer.mockResolvedValueOnce("");
    mockChunkText.mockReturnValueOnce([]);

    await expect(readS3DocumentChunksByRange(pdfParams)).resolves.toEqual([]);

    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockRejectedValueOnce(new Error("S3 down"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("");

    await expect(readS3DocumentChunksByRange(pdfParams)).rejects.toThrow(
      "S3 down",
    );

    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockRejectedValueOnce("non-object error");
    mockExtractTextFromBuffer.mockResolvedValueOnce("");

    await expect(readS3DocumentChunksByRange(pdfParams)).rejects.toBe(
      "non-object error",
    );
  });

  it("falls back to sidecar for sparse watermark PDFs and preserves watermark if sidecar is empty", async () => {
    const pdfParams = {
      ...baseParams,
      mimeType: "application/pdf",
      s3Key: "uploads/watermark.pdf",
    };
    mockEnv.KB_OCR_ENABLED = true;

    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockResolvedValueOnce(Buffer.from("Full OCR content", "utf-8"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("Scanned by CamScanner");
    mockChunkText.mockImplementationOnce((t: string) => [t]);

    const recovered = await readS3DocumentChunksByRange(pdfParams);
    expect(recovered.map((c) => c.content)).toEqual(["Full OCR content"]);

    mockDownloadObject
      .mockResolvedValueOnce(Buffer.from("pdf"))
      .mockResolvedValueOnce(Buffer.from("   ", "utf-8"));
    mockExtractTextFromBuffer.mockResolvedValueOnce("Scanned by CamScanner");
    mockChunkText.mockImplementationOnce((t: string) => [t]);

    const kept = await readS3DocumentChunksByRange(pdfParams);
    expect(kept.map((c) => c.content)).toEqual(["Scanned by CamScanner"]);
  });
});
