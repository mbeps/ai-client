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
