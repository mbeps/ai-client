import type { Attachment } from "@/types/db/chat-schema";

/** Input fields for constructing a `PersistedToolFileRef`. */
export interface BuildPersistedFileRefInput {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  key: string;
  filePath?: string;
}

/** Slim S3-backed file reference returned to LLMs, Realtime streams, and PostgreSQL metadata. */
export interface PersistedToolFileRef {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  key: string;
  file_path?: string;
  s3Persisted: true;
}

/** Input parameters for persisting a tool-generated binary file to S3 and PostgreSQL. */
export interface PersistToolFileInput {
  userId: string;
  owner:
    | { kind: "chat"; messageId?: string | null }
    | { kind: "workflow"; runId: string };
  fileBuffer: Buffer;
  filename: string;
  mimeType?: string;
  s3Prefix: "agent-outputs" | "workflow-outputs";
}

/** Discriminated outcome returned after attempting to persist a tool file. */
export type PersistToolFileOutcome =
  | { ok: true; attachmentRow: Attachment; key: string }
  | {
      ok: false;
      reason: "oversized" | "storage_limit_exceeded" | "storage_error";
    };
