import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import {
  MAX_DOCUMENT_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_SPREADSHEET_SIZE_BYTES,
} from "@/config/attachments";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import {
  EXTENSION_MIME_MAP,
  getExtension,
} from "@/lib/chat/downloads/download-type-inference";
import { getLogger } from "@/lib/logger";
import { lockAndCheckUserStorage } from "@/lib/storage/storage-quota";
import { uploadObject } from "@/lib/storage/upload-object";
import { sanitiseFilename } from "@/lib/utils/sanitise-filename";
import type { AttachmentRow } from "@/lib/workflows/build-file-context";

const log = getLogger(["app", "attachments", "persist-tool-file"]);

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

/** Input fields for constructing a `PersistedToolFileRef`. */
export interface BuildPersistedFileRefInput {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  key: string;
  filePath?: string;
}

/**
 * Builds the canonical slim JSON reference that replaces raw base64 tool outputs.
 */
export function buildPersistedFileRef(
  input: BuildPersistedFileRefInput,
): PersistedToolFileRef {
  return {
    attachmentId: input.attachmentId,
    filename: input.filename,
    mimeType: input.mimeType,
    size: input.size,
    key: input.key,
    ...(input.filePath ? { file_path: input.filePath } : {}),
    s3Persisted: true,
  };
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
  | { ok: true; attachmentRow: AttachmentRow; key: string }
  | {
      ok: false;
      reason: "oversized" | "storage_limit_exceeded" | "storage_error";
    };

function resolveFileMimeType(filename: string, mimeType?: string): string {
  if (mimeType?.trim()) return mimeType.trim();
  const ext = getExtension(filename);
  return (ext && EXTENSION_MIME_MAP[ext]) || "application/octet-stream";
}

function getMaxSizeBytes(
  mimeType: string,
  s3Prefix: "agent-outputs" | "workflow-outputs",
): number {
  if (mimeType.toLowerCase().startsWith("image/")) {
    return s3Prefix === "agent-outputs"
      ? MAX_DOCUMENT_SIZE_BYTES
      : MAX_IMAGE_SIZE_BYTES;
  }
  return MAX_SPREADSHEET_SIZE_BYTES;
}

function buildAttachmentRow(
  input: PersistToolFileInput,
  attachmentId: string,
  safeName: string,
  resolvedMime: string,
  key: string,
): AttachmentRow {
  return {
    id: attachmentId,
    messageId:
      input.owner.kind === "chat" ? (input.owner.messageId ?? null) : null,
    workflowRunId: input.owner.kind === "workflow" ? input.owner.runId : null,
    userId: input.userId,
    name: safeName,
    mimeType: resolvedMime,
    size: input.fileBuffer.length,
    key,
    extractedText: null,
    createdAt: new Date(),
  };
}

/**
 * Persists a binary file produced by a chat MCP tool or workflow step to S3
 * and creates its corresponding `attachment` row using DB-first insert with
 * rollback on S3 upload failure.
 */
export async function persistToolFile(
  input: PersistToolFileInput,
): Promise<PersistToolFileOutcome> {
  const safeName = sanitiseFilename(input.filename);
  const resolvedMime = resolveFileMimeType(safeName, input.mimeType);
  const maxBytes = getMaxSizeBytes(resolvedMime, input.s3Prefix);

  if (input.fileBuffer.length > maxBytes) {
    log.warn("Tool file exceeds size limit", {
      s3Prefix: input.s3Prefix,
      filename: safeName,
      size: input.fileBuffer.length,
      maxBytes,
    });
    return { ok: false, reason: "oversized" };
  }

  const attachmentId = randomUUID();
  const key = `${input.s3Prefix}/${input.userId}/${attachmentId}-${safeName}`;
  const attachmentRow = buildAttachmentRow(
    input,
    attachmentId,
    safeName,
    resolvedMime,
    key,
  );

  try {
    const allowed = await db.transaction(async (tx) => {
      if (
        !(await lockAndCheckUserStorage(
          tx,
          input.userId,
          input.fileBuffer.length,
        ))
      ) {
        return false;
      }

      await tx.insert(attachment).values({
        id: attachmentRow.id,
        userId: attachmentRow.userId,
        messageId: attachmentRow.messageId,
        workflowRunId: attachmentRow.workflowRunId,
        name: attachmentRow.name,
        mimeType: attachmentRow.mimeType,
        size: attachmentRow.size,
        key: attachmentRow.key,
      });

      return true;
    });

    if (!allowed) {
      return { ok: false, reason: "storage_limit_exceeded" };
    }

    try {
      await uploadObject(key, input.fileBuffer, resolvedMime);
    } catch (uploadErr) {
      await db.delete(attachment).where(eq(attachment.id, attachmentId));
      throw uploadErr;
    }

    return { ok: true, attachmentRow, key };
  } catch (err) {
    log.warn("Failed to persist tool file {filename}: {error}", {
      filename: safeName,
      s3Prefix: input.s3Prefix,
      error: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, reason: "storage_error" };
  }
}
