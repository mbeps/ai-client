import type {
  KbDocumentType,
  KbTocEntry,
} from "@/types/knowledgebase/kb-document-row";

/** Input parameters for extracting structured metadata from a knowledgebase document. */
export interface ExtractDocumentMetadataParams {
  documentName: string;
  chunks?: string[];
  chunkCount?: number;
  metadataSample?: string;
  deterministicToc?: KbTocEntry[];
  deterministicDocType?: KbDocumentType;
  deterministicSummary?: string;
  userId: string;
  kbId?: string;
  onFallback?: (reason: string) => void;
}

/** Structured metadata extracted for a knowledgebase document. */
export interface ExtractedDocumentMetadata {
  documentType: KbDocumentType;
  summary: string;
  keyEntities: string[];
  tableOfContents: KbTocEntry[];
}

/**
 * Compact (<20 KB) summary returned by `kb-ingest` Step 1 (`extract-and-embed`)
 * and passed into Step 2 (`metadata-relations-and-finalize`) without serializing raw chunks.
 */
export type IngestExtractStageResult =
  | { deleted: true }
  | {
      deleted: false;
      ragMode: "hybrid" | "vector" | "file_read";
      chunkCount: number;
      tokenCount: number;
      truncated: boolean;
      metadataSample: string;
      deterministicToc: KbTocEntry[];
      deterministicDocType: KbDocumentType;
      deterministicSummary: string;
      s3Key?: string;
    };
