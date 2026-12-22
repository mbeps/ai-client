const mockEnv = vi.hoisted(() => ({
  KB_OCR_PAGES_PER_BATCH: 2,
}));

vi.mock("@/config/env", () => ({ env: mockEnv }));

const mockResolveOcrModelProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/resolve-ocr-model-provider", () => ({
  resolveOcrModelProvider: mockResolveOcrModelProvider,
}));

const mockSplitPdfIntoBatches = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/split-pdf-batches", () => ({
  splitPdfIntoBatches: mockSplitPdfIntoBatches,
}));

const mockGenerateStructuredObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/generate-structured-object", () => ({
  generateStructuredObject: mockGenerateStructuredObject,
}));

vi.mock("@/lib/rag/extract-text-server", () => ({
  MAX_DOCUMENT_CHARS_LIMIT: 20,
}));

import { APICallError } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RAG_CONFIG } from "@/config/rag";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { extractTextWithOcr } from "@/lib/rag/extract-text-with-ocr";

describe("extractTextWithOcr", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveOcrModelProvider.mockResolvedValue({
      sdkProvider: { chat: () => ({ id: "ocr-model" }) },
      modelId: "ocr-model",
    });
  });

  it("concatenates batches with hasText=true and skips hasText=false", async () => {
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 2 },
      { buffer: Buffer.from("b2"), startPage: 3, endPage: 4 },
      { buffer: Buffer.from("b3"), startPage: 5, endPage: 5 },
    ]);
    mockGenerateStructuredObject
      .mockResolvedValueOnce({ markdown: "Page 1", hasText: true })
      .mockResolvedValueOnce({ markdown: "ignored", hasText: false })
      .mockResolvedValueOnce({ markdown: "Page 5", hasText: true });

    const text = await extractTextWithOcr({
      buffer: Buffer.from("pdf"),
      documentName: "scan.pdf",
      userId: "user-1",
    });

    expect(text).toBe("Page 1\n\nPage 5");
    expect(mockGenerateStructuredObject).toHaveBeenCalledTimes(3);
    expect(mockGenerateStructuredObject).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: RAG_CONFIG.LLM_TIMEOUT }),
    );
  });

  it("stops early and clamps output at MAX_DOCUMENT_CHARS_LIMIT", async () => {
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
      { buffer: Buffer.from("b2"), startPage: 2, endPage: 2 },
    ]);
    mockGenerateStructuredObject.mockResolvedValueOnce({
      markdown: "1234567890123456789012345",
      hasText: true,
    });

    const text = await extractTextWithOcr({
      buffer: Buffer.from("pdf"),
      documentName: "long.pdf",
      userId: "user-1",
    });

    expect(text).toHaveLength(20);
    expect(mockGenerateStructuredObject).toHaveBeenCalledTimes(1);
  });

  it("rethrows 429 rate limits as RateLimitError for Inngest retry", async () => {
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce(
      new APICallError({
        message: "Too many requests",
        url: "https://api.example.com",
        requestBodyValues: {},
        statusCode: 429,
      }),
    );

    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "scan.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RateLimitError);
  });

  it("maps unsupported-media 4xx errors to RagExtractionEmptyError", async () => {
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce(
      new APICallError({
        message: "Unsupported media type",
        url: "https://api.example.com",
        requestBodyValues: {},
        statusCode: 415,
      }),
    );

    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "scan.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RagExtractionEmptyError);
  });

  it("rethrows 5xx errors unchanged", async () => {
    const serverError = new APICallError({
      message: "Internal server error",
      url: "https://api.example.com",
      requestBodyValues: {},
      statusCode: 503,
    });
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce(serverError);

    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "scan.pdf",
        userId: "user-1",
      }),
    ).rejects.toBe(serverError);
  });

  it("throws RagExtractionEmptyError when split fails or all batches have no text", async () => {
    mockSplitPdfIntoBatches.mockRejectedValueOnce(new Error("Corrupted PDF"));
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RagExtractionEmptyError);

    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockResolvedValueOnce({
      markdown: "   ",
      hasText: true,
    });
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "blank.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RagExtractionEmptyError);
  });

  it("handles generic status objects, non-Error throws, and existing RateLimitError", async () => {
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce({
      status: 422,
      message: "Unprocessable PDF",
    });
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RagExtractionEmptyError);

    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce("raw failure");
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toThrow("raw failure");

    const rateErr = new RateLimitError("already wrapped");
    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce(rateErr);
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toBe(rateErr);

    mockSplitPdfIntoBatches.mockRejectedValueOnce("non-error split failure");
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toThrow("non-error split failure");

    mockSplitPdfIntoBatches.mockResolvedValueOnce([
      { buffer: Buffer.from("b1"), startPage: 1, endPage: 1 },
    ]);
    mockGenerateStructuredObject.mockRejectedValueOnce({
      status: 429,
      message: "too many requests",
    });
    await expect(
      extractTextWithOcr({
        buffer: Buffer.from("pdf"),
        documentName: "bad.pdf",
        userId: "user-1",
      }),
    ).rejects.toBeInstanceOf(RateLimitError);
  });
});
