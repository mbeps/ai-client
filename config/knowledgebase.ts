import type { KbIngestStepId } from "@/types/knowledgebase/kb-ingest-steps";

/**
 * Knowledge base document upload constraints and accepted formats.
 */
export const KB_CONFIG = {
  ACCEPTED_EXTENSIONS: ".pdf,.txt,.md",
  ALLOWED_MIME_TYPES: new Set([
    "application/pdf",
    "text/plain",
    "text/markdown",
  ]),
  MAX_FILE_SIZE_MB: 50,
  MAX_FILE_SIZE_BYTES: 50 * 1024 * 1024,
  MAX_DOCS_PER_KB: 500,
  MAX_DELETE_BATCH_SIZE: 50,
} as const;

/**
 * Ordered display definitions for document upload and ingestion progress steps.
 */
export const KB_INGEST_STEPS: ReadonlyArray<{
  id: KbIngestStepId;
  label: string;
}> = [
  { id: "uploading", label: "Uploading document" },
  { id: "extracting", label: "Extracting & chunking text" },
  { id: "embedding", label: "Generating embeddings" },
  { id: "metadata", label: "Generating metadata" },
  { id: "relations", label: "Creating relations" },
];

/**
 * Directed relationship types linking documents within a knowledge base graph.
 */
export const KB_RELATION_TYPES = [
  "references",
  "supersedes",
  "supplements",
  "contradicts",
  "depicts",
] as const;

export type KbRelationType = (typeof KB_RELATION_TYPES)[number];
