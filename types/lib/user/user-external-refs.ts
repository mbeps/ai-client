/**
 * Snapshot of external store references (S3, Qdrant, active Inngest jobs)
 * captured immediately before Better Auth deletes a user row and PostgreSQL
 * cascades related records.
 */
export interface UserExternalRefsSnapshot {
  userId: string;
  attachmentKeys: string[];
  kbIds: string[];
  kbS3Keys: string[];
  activeChatIds: string[];
  activeWorkflowRunIds: string[];
  activeTranslationIds: string[];
  activeReindexKbIds: string[];
  activeDocumentIngestTargets: Array<{ documentId: string; kbId: string }>;
}
