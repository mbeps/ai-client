import type {
  KbDocumentType,
  KbTocEntry,
} from "@/types/knowledgebase/kb-document-row";

export interface ExtractDocumentMetadataParams {
  documentName: string;
  chunks: string[];
  userId: string;
  kbId?: string;
  onFallback?: (reason: string) => void;
}

export interface ExtractedDocumentMetadata {
  documentType: KbDocumentType;
  summary: string;
  keyEntities: string[];
  tableOfContents: KbTocEntry[];
}
