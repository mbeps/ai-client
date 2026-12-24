/**
 * Parameters for reading a range of deterministic document chunks from S3.
 *
 * @author Maruf Bepary
 */
export interface ReadS3DocumentChunksParams {
  /** Unique document UUID. */
  documentId: string;
  /** Original filename of the document. */
  documentName: string;
  /** MIME type used for text extraction. */
  mimeType: string;
  /** Object storage key in S3/MinIO. */
  s3Key: string;
  /** Knowledge base UUID where the document resides. */
  kbId: string;
  /** Optional 0-based inclusive start chunk index. */
  startIndex?: number;
  /** Optional 0-based inclusive end chunk index. */
  endIndex?: number;
  /** Optional per-turn cache mapping documentId to extracted chunks. */
  cache?: Map<string, string[]>;
  /** Optional in-flight promise map to coalesce concurrent S3 reads for the same documentId. */
  inFlight?: Map<string, Promise<string[]>>;
}
