/**
 * Minimum trimmed character count for a PDF's embedded text layer before
 * treating it as scanned/watermark-only and falling back to OCR or sidecar text.
 */
const SPARSE_PDF_TEXT_THRESHOLD = 100;

/**
 * Determines whether extracted PDF text is sparse enough to require OCR or sidecar fallback.
 * ponytail: uses whole-document char threshold to catch scanned PDFs and watermarks
 * (ceiling: mixed typed+scanned PDFs with >= 100 typed chars skip OCR);
 * upgrade path: per-page text-density inspection.
 *
 * @param text - Text extracted from the PDF's embedded text layer
 * @param mimeType - MIME type of the document
 * @returns `true` when the document is a PDF with fewer than `SPARSE_PDF_TEXT_THRESHOLD` trimmed characters
 * @author Maruf Bepary
 */
export function isSparsePdfText(text: string, mimeType: string): boolean {
  return (
    mimeType === "application/pdf" &&
    text.trim().length < SPARSE_PDF_TEXT_THRESHOLD
  );
}

/**
 * Derives the S3 key for the cached Markdown OCR sidecar of a PDF document.
 * No separate DB column is stored so DB and S3 stay free of drift.
 *
 * @param s3Key - Original document S3 object key
 * @returns Sidecar object key ending with `.extracted.md`
 * @author Maruf Bepary
 */
export function getExtractedSidecarKey(s3Key: string): string {
  return `${s3Key}.extracted.md`;
}

/**
 * Returns `true` strictly for S3 "object not found" errors (`NoSuchKey`, `NotFound`, or HTTP 404).
 * Real S3 outages, credential errors, or timeouts return `false` so callers never swallow them.
 *
 * @param err - Caught error from an S3 SDK operation
 * @returns Whether the error indicates a missing object
 * @author Maruf Bepary
 */
export function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === "NoSuchKey" ||
    candidate.name === "NotFound" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}
