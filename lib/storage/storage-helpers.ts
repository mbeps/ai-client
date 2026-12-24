import type { StorageSource } from "@/types/settings/storage-stats";

/** Maximum age before an unlinked attachment is considered stale and safe to clean up (24 hours). */
export const STALE_UNLINKED_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Classifies an attachment row by its parent link (`messageId`, `workflowRunId`, or neither).
 */
export function resolveAttachmentSource(
  messageId: string | null,
  workflowRunId: string | null,
): StorageSource {
  if (messageId) return "chat";
  if (workflowRunId) return "workflow";
  return "unlinked";
}
