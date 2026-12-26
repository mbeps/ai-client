import type { ToolSet } from "ai";
import { extractBinaryFilePayload } from "@/lib/attachments/file-payload-extractor";
import {
  buildPersistedFileRef,
  persistToolFile,
} from "@/lib/attachments/persist-tool-file";
import { extractPathFromRecord } from "@/lib/chat/downloads/download-eligibility";
import {
  isInternalNonProducerTool,
  isStagingTool,
  isToolErrorResult,
} from "@/lib/chat/downloads/tool-name-classifiers";
import { STORAGE_LIMIT_MESSAGE } from "@/lib/storage/storage-quota";
import type { ToolFilePersistenceContext } from "@/types/lib/chat/wrap-mcp-tool-file-persistence";

/**
 * Wraps executable MCP tools so binary/base64 file payloads are persisted to S3
 * before reaching the AI SDK tool loop, Inngest Realtime, or PostgreSQL metadata.
 */
export function wrapToolMapWithFilePersistence(
  tools: ToolSet,
  ctx: ToolFilePersistenceContext,
): ToolSet {
  const wrapped: ToolSet = {};

  for (const [toolName, toolDef] of Object.entries(tools)) {
    const originalExecute = toolDef?.execute;
    if (
      typeof originalExecute !== "function" ||
      isStagingTool(toolName) ||
      isInternalNonProducerTool(toolName)
    ) {
      wrapped[toolName] = toolDef;
      continue;
    }

    wrapped[toolName] = {
      ...toolDef,
      execute: async (args, options) => {
        const result = await originalExecute.call(toolDef, args, options);
        if (isToolErrorResult(result)) return result;

        const extracted = extractBinaryFilePayload(result, args);
        if (!extracted) return result;
        if (extracted.kind === "oversized") {
          return {
            error: "Generated file exceeds the maximum allowed size",
            reason: "oversized",
            filename: extracted.filename || `${toolName}-output.bin`,
          };
        }

        const filename = extracted.filename || `${toolName}-output.bin`;
        const fileBuffer = Buffer.from(extracted.base64, extracted.encoding);

        const owner =
          ctx.owner?.kind === "workflow"
            ? { kind: "workflow" as const, runId: ctx.owner.runId }
            : { kind: "chat" as const, messageId: null };
        const s3Prefix = ctx.s3Prefix ?? "agent-outputs";

        const persisted = await persistToolFile({
          userId: ctx.userId,
          owner,
          fileBuffer,
          filename,
          mimeType: extracted.mimeType,
          s3Prefix,
        });

        if (!persisted.ok) {
          const errorMessage =
            persisted.reason === "oversized"
              ? "Generated file exceeds the maximum allowed size"
              : persisted.reason === "storage_limit_exceeded"
                ? STORAGE_LIMIT_MESSAGE
                : "Failed to save generated file to storage";
          return {
            error: errorMessage,
            reason: persisted.reason,
            filename,
          };
        }

        ctx.stagedAttachmentIds?.push(persisted.attachmentRow.id);
        ctx.stagedAttachmentKeys?.push(persisted.key);

        return buildPersistedFileRef({
          attachmentId: persisted.attachmentRow.id,
          filename: persisted.attachmentRow.name,
          mimeType: persisted.attachmentRow.mimeType,
          size: persisted.attachmentRow.size,
          key: persisted.key,
          filePath:
            extractPathFromRecord(result) ?? extractPathFromRecord(args),
        });
      },
    };
  }

  return wrapped;
}
