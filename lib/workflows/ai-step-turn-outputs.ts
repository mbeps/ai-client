import type { ModelMessage } from "ai";
import { NonRetriableError } from "inngest";
import { parsePersistedToolFileRef } from "@/lib/attachments/parse-persisted-tool-file-ref";
import { getExtension } from "@/lib/chat/downloads/download-type-inference";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { normalizeRateLimitMessage } from "@/lib/error/normalize-rate-limit-message";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import { extractArtifactFromToolPayload } from "@/lib/workflows/extract-artifact-from-tool-payload";
import { extractUploadedFilePath } from "@/lib/workflows/extract-uploaded-file-path";
import { isSpreadsheetMutationTool } from "@/lib/workflows/is-spreadsheet-mutation-tool";
import type { AppError } from "@/types/error/app-error";
import type { StepTurnOutputs } from "@/types/lib/workflows/ai-step-turn-outputs";
import type { ToolCallState } from "@/types/tool/tool-call";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

const SPREADSHEET_EXTS = new Set(["xlsx", "xls", "csv", "ods"]);

/** Extracts persisted file metadata from a tool result payload, if present. */
function extractPersistedFileMeta(
  payload: unknown,
): { attachmentId: string; filename?: string; mimeType?: string } | null {
  const record = parsePersistedToolFileRef(payload);
  if (!record) return null;
  return {
    attachmentId: record.attachmentId,
    filename: typeof record.filename === "string" ? record.filename : undefined,
    mimeType: typeof record.mimeType === "string" ? record.mimeType : undefined,
  };
}

/** Returns `true` if persisted file metadata represents a spreadsheet file. */
function isSpreadsheetFileMeta(meta: {
  filename?: string;
  mimeType?: string;
}): boolean {
  const mime = meta.mimeType?.toLowerCase() ?? "";
  if (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime === "text/csv" ||
    mime === "application/vnd.oasis.opendocument.spreadsheet"
  ) {
    return true;
  }
  const ext = meta.filename ? getExtension(meta.filename) : undefined;
  return Boolean(ext && SPREADSHEET_EXTS.has(ext.toLowerCase()));
}

/**
 * Emits realtime tool events and aggregates artifact/spreadsheet side effects for an AI step.
 */
export async function collectStepTurnOutputs(params: {
  steps: Array<{
    toolCalls?: Array<{
      toolCallId: string;
      toolName: string;
      input?: unknown;
      args?: unknown;
    }>;
    toolResults?: Array<{
      toolCallId: string;
      toolName: string;
      output?: unknown;
      result?: unknown;
    }>;
  }>;
  resumedResults: Array<{
    toolCallId: string;
    toolName: string;
    args: unknown;
    result: unknown;
  }>;
  toolSourceMap: Record<string, string>;
  nodeId: string;
  emit: (data: WorkflowStreamEvent) => Promise<void> | void;
}): Promise<StepTurnOutputs> {
  const { steps, resumedResults, toolSourceMap, nodeId, emit } = params;

  let stepHasSpreadsheetMutations = false;
  let activeWorkbookFilePath: string | null = null;
  let stepArtifact: Record<string, unknown> | null = null;
  let hasPersistedSpreadsheet = false;
  const persistedAttachmentIdSet = new Set<string>();
  const toolCalls: ToolCallState[] = [];

  const inspectResult = (
    toolCallId: string,
    toolName: string,
    args: unknown,
    payload: unknown,
  ) => {
    if (isSpreadsheetMutationTool(toolName)) {
      stepHasSpreadsheetMutations = true;
    }
    const persistedMeta = extractPersistedFileMeta(payload);
    if (persistedMeta) {
      persistedAttachmentIdSet.add(persistedMeta.attachmentId);
      if (isSpreadsheetFileMeta(persistedMeta)) {
        hasPersistedSpreadsheet = true;
      }
    }
    const extractedPath =
      extractUploadedFilePath(payload) ??
      (args ? extractUploadedFilePath(args) : null);
    if (extractedPath) {
      activeWorkbookFilePath = extractedPath;
    }
    if (toolName === "manage_artifact") {
      const extracted = extractArtifactFromToolPayload(payload);
      if (extracted) {
        stepArtifact = extracted;
      }
    }
    toolCalls.push({
      toolCallId,
      toolName,
      args,
      result: payload,
      serverName: toolSourceMap[toolName],
      status: "complete",
    });
  };

  for (const r of resumedResults) {
    inspectResult(r.toolCallId, r.toolName, r.args, r.result);
  }

  for (const stepInfo of steps) {
    const callById = new Map<string, unknown>();
    for (const tc of stepInfo.toolCalls ?? []) {
      callById.set(tc.toolCallId, tc.input ?? tc.args);
      await emit({
        type: "tool-call",
        nodeId,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        args: tc.input ?? tc.args,
        serverName: toolSourceMap[tc.toolName],
      });
    }

    for (const tr of stepInfo.toolResults ?? []) {
      const payload = tr.output ?? tr.result;
      const formattedResult =
        typeof payload === "object" && payload !== null
          ? JSON.stringify(payload, null, 2)
          : payload;
      await emit({
        type: "tool-result",
        nodeId,
        toolCallId: tr.toolCallId,
        toolName: tr.toolName,
        result: formattedResult,
        serverName: toolSourceMap[tr.toolName],
      });
      inspectResult(
        tr.toolCallId,
        tr.toolName,
        callById.get(tr.toolCallId),
        payload,
      );
    }
  }

  return {
    stepHasSpreadsheetMutations,
    activeWorkbookFilePath,
    stepArtifact,
    persistedAttachmentIds: Array.from(persistedAttachmentIdSet),
    hasPersistedSpreadsheet,
    toolCalls,
  };
}

/** Unwraps AI SDK tool result wrapper objects to expose their underlying output value. */
function unwrapToolResultOutput(output: unknown): unknown {
  if (
    typeof output === "object" &&
    output !== null &&
    "value" in output &&
    "type" in output
  ) {
    return (output as { value: unknown }).value;
  }
  return output;
}

/**
 * Reconstructs completed auto-approved Round 1 tool calls and results from
 * `approvalResume.messages` so resumed AI steps retain prior tool outputs.
 */
export function extractResumedToolResults(messages?: ModelMessage[]): Array<{
  toolCallId: string;
  toolName: string;
  args: unknown;
  result: unknown;
}> {
  if (!messages || messages.length === 0) return [];

  const callArgsById = new Map<string, unknown>();
  for (const msg of messages) {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.type === "tool-call") {
        callArgsById.set(part.toolCallId, part.input);
      }
    }
  }

  const results: Array<{
    toolCallId: string;
    toolName: string;
    args: unknown;
    result: unknown;
  }> = [];

  for (const msg of messages) {
    if (msg.role !== "tool" || !Array.isArray(msg.content)) continue;
    for (const part of msg.content) {
      if (part.type !== "tool-result") continue;
      results.push({
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        args: callArgsById.get(part.toolCallId),
        result: unwrapToolResultOutput(part.output),
      });
    }
  }

  return results;
}

/**
 * Classifies errors raised inside an AI step into structured error codes and safe messages.
 */
export function classifyAiStepError(err: unknown): AppError {
  if (err instanceof ToolsNotSupportedError) {
    return { message: err.message, code: "TOOLS_NOT_SUPPORTED" };
  }
  if (err instanceof VisionNotSupportedError) {
    return { message: err.message, code: "VISION_NOT_SUPPORTED" };
  }
  if (err instanceof NonRetriableError) {
    return { message: err.message, code: ERROR_CODE.INVALID_INPUT };
  }
  if (isRateLimitError(err)) {
    return {
      message: normalizeRateLimitMessage(err),
      code: ERROR_CODE.RATE_LIMIT,
    };
  }
  return maskInternalError("execute workflow AI step");
}
