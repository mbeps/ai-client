import { tool } from "ai";
import { z } from "zod";
import type { ScratchpadAccessMode } from "@/config/agent-guardrails";
import { getLogger } from "@/lib/logger";
import { listScratchpadFiles } from "@/lib/subagents/list-scratchpad-files";
import { readScratchpadFile } from "@/lib/subagents/read-scratchpad-file";
import {
  MAX_SCRATCHPAD_CONTENT_BYTES,
  upsertScratchpadFile,
} from "@/lib/subagents/scratchpad-service";

const log = getLogger(["app", "subagents", "tools"]);

const scratchpadFilePathSchema = z
  .string()
  .trim()
  .min(1, "File path cannot be empty")
  .max(512, "File path cannot exceed 512 characters")
  .refine((p) => !p.includes("\0"), "File path cannot contain null bytes");

/**
 * Represents scratchpad tool context.
 *
 * @author Maruf Bepary
 */
export interface ScratchpadToolContext {
  chatId: string;
  messageId: string;
  workerRole: string;
  scratchpadAccess?: ScratchpadAccessMode;
}

/**
 * Registers internal scratchpad tools that allow subagents and the orchestrator to read, write, and list shared files during a turn, respecting `scratchpadAccess` guardrails.
 *
 * @param context - Target context
 * @returns Registered scratchpad tools
 * @author Maruf Bepary
 */
export function registerScratchpadTools(context: ScratchpadToolContext) {
  const {
    chatId,
    messageId,
    workerRole,
    scratchpadAccess = "read_write",
  } = context;

  if (scratchpadAccess === "none") {
    return {};
  }

  const scratchpadWriteTool = tool({
    description:
      "Writes or updates an intermediate file in the shared scratchpad. " +
      "Use this to persist structured data, findings, outlines, or draft code for review, " +
      "peer cross-referencing, or user inspection without bloating conversational context. " +
      "DO NOT use this for trivial chat responses.",
    inputSchema: z.object({
      filePath: scratchpadFilePathSchema.describe(
        "Relative file path (e.g., 'notes/findings.md', 'specs/plan.json').",
      ),
      content: z
        .string()
        .max(MAX_SCRATCHPAD_CONTENT_BYTES, "Content cannot exceed 1MB")
        .describe("Text or JSON content to store."),
    }),
    execute: async ({ filePath, content }) => {
      try {
        const result = await upsertScratchpadFile({
          chatId,
          messageId,
          filePath,
          content,
          writtenByRole: workerRole,
        });

        return {
          success: true,
          filePath: result.filePath,
          version: result.version,
          message: `Successfully saved "${result.filePath}" (v${result.version}).`,
        };
      } catch (error) {
        log.error("Failed to write to scratchpad: {error}", {
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to write scratchpad file",
        };
      }
    },
  });

  const scratchpadReadTool = tool({
    description:
      "Reads a file from the shared scratchpad for this conversation turn. " +
      "Use this to access notes, specifications, or outputs written by earlier steps or peer subagents.",
    inputSchema: z.object({
      filePath: scratchpadFilePathSchema.describe("Path of the file to read."),
      startLine: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Optional 1-indexed starting line to read from."),
      lineCount: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe("Optional maximum number of lines to read."),
    }),
    execute: async ({ filePath, startLine, lineCount }) => {
      try {
        const file = await readScratchpadFile(messageId, filePath);
        if (!file) {
          return {
            success: false,
            error: `File "${filePath}" not found in scratchpad.`,
          };
        }

        let content = file.content;
        const allLines = content.split("\n");
        const totalLines = allLines.length;

        if (startLine !== undefined || lineCount !== undefined) {
          const startIdx = Math.max(0, (startLine ?? 1) - 1);
          const count = lineCount ?? 200;
          const slice = allLines.slice(startIdx, startIdx + count);
          content = slice.join("\n");
        }

        if (content.length > 15000) {
          // Guardrail against massive context dumps even when line-paginated
          content =
            content.slice(0, 15000) +
            `\n\n[... File truncated at 15,000 characters. Total lines: ${totalLines}. Specify startLine and lineCount to read specific sections.]`;
        }

        return {
          success: true,
          filePath: file.filePath,
          content,
          totalLines,
          writtenByRole: file.writtenByRole,
          version: file.version,
        };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to read scratchpad file",
        };
      }
    },
  });

  const scratchpadListTool = tool({
    description:
      "Lists all intermediate files currently stored in the shared scratchpad for this turn.",
    inputSchema: z.object({}),
    execute: async () => {
      try {
        const files = await listScratchpadFiles(messageId);
        return {
          success: true,
          files: files.map((f) => ({
            filePath: f.filePath,
            writtenByRole: f.writtenByRole,
            version: f.version,
            sizeBytes: f.sizeBytes,
          })),
        };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to list scratchpad files",
        };
      }
    },
  });

  if (scratchpadAccess === "read_only") {
    return {
      scratchpad_read: scratchpadReadTool,
      scratchpad_list: scratchpadListTool,
    };
  }

  return {
    scratchpad_write: scratchpadWriteTool,
    scratchpad_read: scratchpadReadTool,
    scratchpad_list: scratchpadListTool,
  };
}
