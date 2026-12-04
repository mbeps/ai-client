import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when document extraction for RAG produces no usable content.
 * Occurs when file is empty, corrupted, or contains no extractable text.
 * Used in knowledge base document ingestion flow.
 *
 * @author Maruf Bepary
 */
export class RagExtractionEmptyError extends Error {
  readonly code = ERROR_CODE.RAG_EXTRACTION_EMPTY;

  constructor(
    message = "The RAG extraction resulted in no content to process",
  ) {
    super(message);
    this.name = "RagExtractionEmptyError";
  }
}
