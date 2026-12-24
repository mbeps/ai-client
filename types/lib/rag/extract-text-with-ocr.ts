/**
 * Parameters for extracting text from a scanned/image-only PDF via an LLM OCR model.
 *
 * @author Maruf Bepary
 */
export interface ExtractTextWithOcrParams {
  buffer: Buffer;
  documentName: string;
  userId: string;
  abortSignal?: AbortSignal;
}
