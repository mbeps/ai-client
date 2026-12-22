import { PDFDocument } from "pdf-lib";

/**
 * Default maximum serialized byte size for a single PDF batch sent to an OCR model.
 */
const DEFAULT_MAX_PDF_BATCH_BYTES = 10 * 1024 * 1024;

/**
 * A contiguous page range extracted into a standalone valid PDF buffer.
 * Page numbers are 1-indexed and inclusive.
 *
 * @author Maruf Bepary
 */
export interface PdfBatch {
  buffer: Buffer;
  startPage: number;
  endPage: number;
}

/**
 * Copies a 1-indexed inclusive page range `[startPage, endPage]` into a new PDF buffer.
 */
async function buildSubPdf(
  sourceDoc: PDFDocument,
  startPage: number,
  endPage: number,
): Promise<Buffer> {
  const subDoc = await PDFDocument.create();
  const indices: number[] = [];
  for (let page = startPage; page <= endPage; page++) {
    indices.push(page - 1);
  }
  const copiedPages = await subDoc.copyPages(sourceDoc, indices);
  for (const copied of copiedPages) {
    subDoc.addPage(copied);
  }
  const bytes = await subDoc.save();
  return Buffer.from(bytes);
}

/**
 * Builds a batch for `[startPage, endPage]`, recursively halving if the serialized
 * sub-PDF exceeds `maxBatchBytes` and contains more than one page.
 */
async function splitRangeByBytes(
  sourceDoc: PDFDocument,
  startPage: number,
  endPage: number,
  maxBatchBytes: number,
): Promise<PdfBatch[]> {
  const batchBuffer = await buildSubPdf(sourceDoc, startPage, endPage);
  if (batchBuffer.byteLength <= maxBatchBytes || startPage === endPage) {
    return [{ buffer: batchBuffer, startPage, endPage }];
  }

  const mid = Math.floor((startPage + endPage) / 2);
  const left = await splitRangeByBytes(
    sourceDoc,
    startPage,
    mid,
    maxBatchBytes,
  );
  const right = await splitRangeByBytes(
    sourceDoc,
    mid + 1,
    endPage,
    maxBatchBytes,
  );
  return [...left, ...right];
}

/**
 * Splits a PDF buffer into valid sub-PDF batches bounded by both `pagesPerBatch`
 * and `maxBatchBytes`. Takes a zero-copy fast path when the full PDF already fits.
 *
 * @param buffer - Raw PDF file bytes
 * @param pagesPerBatch - Maximum number of pages per initial batch
 * @param maxBatchBytes - Maximum serialized batch size in bytes (defaults to 10 MB)
 * @returns Ordered array of standalone PDF batches with 1-indexed inclusive page bounds
 * @throws {Error} When the PDF is corrupted or cannot be parsed
 * @author Maruf Bepary
 */
export async function splitPdfIntoBatches(
  buffer: Buffer,
  pagesPerBatch: number,
  maxBatchBytes: number = DEFAULT_MAX_PDF_BATCH_BYTES,
): Promise<PdfBatch[]> {
  if (pagesPerBatch < 1) {
    throw new Error("pagesPerBatch must be at least 1.");
  }

  let sourceDoc: PDFDocument;
  try {
    // Convert via Uint8Array copy so pdf-lib's instanceof check passes across VM realms (e.g. jsdom).
    sourceDoc = await PDFDocument.load(new Uint8Array(buffer));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `PDF is password-protected or corrupted and cannot be split for OCR: ${detail}`,
    );
  }

  const totalPages = sourceDoc.getPageCount();
  if (totalPages === 0) {
    throw new Error("PDF contains no pages to process for OCR.");
  }

  if (totalPages <= pagesPerBatch && buffer.byteLength <= maxBatchBytes) {
    return [{ buffer, startPage: 1, endPage: totalPages }];
  }

  const batches: PdfBatch[] = [];
  for (let start = 1; start <= totalPages; start += pagesPerBatch) {
    const end = Math.min(start + pagesPerBatch - 1, totalPages);
    const rangeBatches = await splitRangeByBytes(
      sourceDoc,
      start,
      end,
      maxBatchBytes,
    );
    batches.push(...rangeBatches);
  }
  return batches;
}
