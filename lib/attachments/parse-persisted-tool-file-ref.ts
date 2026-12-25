/**
 * Validates and normalizes an S3-persisted tool file reference payload.
 * Client-safe zero-dependency leaf helper shared by chat download extraction
 * and workflow step output collectors.
 */
export function parsePersistedToolFileRef(
  raw: unknown,
):
  | (Record<string, unknown> & { attachmentId: string; s3Persisted: true })
  | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (record.s3Persisted !== true) return null;
  if (typeof record.attachmentId !== "string" || !record.attachmentId.trim()) {
    return null;
  }
  return {
    ...record,
    s3Persisted: true,
    attachmentId: record.attachmentId.trim(),
  };
}
