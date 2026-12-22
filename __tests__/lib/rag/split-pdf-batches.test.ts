import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { splitPdfIntoBatches } from "@/lib/rag/split-pdf-batches";

async function createTestPdf(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([200, 200]);
  }
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

describe("splitPdfIntoBatches", () => {
  it("takes the fast path and returns the original buffer when within page and byte limits", async () => {
    const pdf = await createTestPdf(3);
    const batches = await splitPdfIntoBatches(pdf, 5, 1024 * 1024);

    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual({
      buffer: pdf,
      startPage: 1,
      endPage: 3,
    });
  });

  it("splits multi-page PDFs into batches of pagesPerBatch", async () => {
    const pdf = await createTestPdf(7);
    const batches = await splitPdfIntoBatches(pdf, 3, 1024 * 1024);

    expect(batches.map((b) => [b.startPage, b.endPage])).toEqual([
      [1, 3],
      [4, 6],
      [7, 7],
    ]);

    for (const batch of batches) {
      const parsed = await PDFDocument.load(new Uint8Array(batch.buffer));
      expect(parsed.getPageCount()).toBe(batch.endPage - batch.startPage + 1);
    }
  });

  it("recursively halves a batch when it exceeds maxBatchBytes down to single pages", async () => {
    const pdf = await createTestPdf(4);
    const batches = await splitPdfIntoBatches(pdf, 4, 1);

    expect(batches.map((b) => [b.startPage, b.endPage])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
  });

  it("throws a clear error for corrupted PDF bytes", async () => {
    await expect(
      splitPdfIntoBatches(Buffer.from("not a pdf"), 5),
    ).rejects.toThrow("password-protected or corrupted");
  });

  it("throws when pagesPerBatch is less than 1", async () => {
    const pdf = await createTestPdf(1);
    await expect(splitPdfIntoBatches(pdf, 0)).rejects.toThrow(
      "pagesPerBatch must be at least 1.",
    );
  });

  it("throws when PDF contains zero pages", async () => {
    const pdf = await createTestPdf(1);
    const spy = vi
      .spyOn(PDFDocument.prototype, "getPageCount")
      .mockReturnValueOnce(0);
    try {
      await expect(splitPdfIntoBatches(pdf, 5)).rejects.toThrow(
        "PDF contains no pages to process for OCR.",
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("formats non-Error load rejections clearly", async () => {
    const spy = vi
      .spyOn(PDFDocument, "load")
      .mockRejectedValueOnce("bad binary");
    try {
      await expect(splitPdfIntoBatches(Buffer.from("x"), 5)).rejects.toThrow(
        "bad binary",
      );
    } finally {
      spy.mockRestore();
    }
  });
});
