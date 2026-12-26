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
import type { Attachment } from "@/types/db/chat-schema";
import type {
  BuildPersistedFileRefInput,
  PersistedToolFileRef,
  PersistToolFileInput,
  PersistToolFileOutcome,
} from "@/types/lib/attachments/persist-tool-file";

const log = getLogger(["app", "attachments", "persist-tool-file"]);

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

/**
 * Resolves a file's MIME type from an explicit value or filename extension.
 */
function resolveFileMimeType(filename: string, mimeType?: string): string {
  if (mimeType?.trim()) return mimeType.trim();
  const ext = getExtension(filename);
  return (ext && EXTENSION_MIME_MAP[ext]) || "application/octet-stream";
}

/**
 * Returns the maximum allowed output file size for the given MIME type and S3 prefix.
 */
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

/**
 * Builds the `attachment` row metadata object for a persisted tool output file.
 */
function buildAttachmentRow(
  input: PersistToolFileInput,
  attachmentId: string,
  safeName: string,
  resolvedMime: string,
  key: string,
): Attachment {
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
