import type { ModelMessage } from "ai";
import { getLogger } from "@/lib/logger";
import { sanitizeSubagentOutput } from "@/lib/subagents/subagent-dispatch-tool";

const log = getLogger(["app", "chat", "messages"]);

/**
 * Text content part for Vercel AI SDK model messages.
 * @author Maruf Bepary
 */
type TextPart = { type: "text"; text: string };

/**
 * File content part for Vercel AI SDK v7 model messages.
 * @author Maruf Bepary
 */
type FilePart = {
  type: "file";
  data: { type: "url"; url: string };
  mediaType: string;
};

/**
 * Chat message from the request, including attachments and metadata.
 * Includes extracted text from documents and data URLs for images.
 * @author Maruf Bepary
 */
type HistoryMessage = {
  role: string;
  content:
    | string
    | Array<{ type: string; text?: string; image?: string; mimeType?: string }>;
  attachments?: Array<{
    id: string;
    type?: string;
    url?: string;
    name: string;
    mimeType?: string;
    extractedText?: string | null;
    key?: string;
  }>;
  metadata?: string | null;
};

const LARGE_OUTPUT_NOTICE =
  "\n\n[... Large tool output truncated for context window limits ...]";

/**
 * Builds text parts for document and non-image file attachments.
 *
 * @param attachments - Target attachments
 * @returns The resolved result
 * @author Maruf Bepary
 */
function buildDocumentAndFileParts(
  attachments: NonNullable<HistoryMessage["attachments"]>,
): TextPart[] {
  const parts: TextPart[] = [];
  for (const att of attachments) {
    if (att.type === "document" && att.extractedText) {
      parts.push({
        type: "text",
        text: `[Document: ${att.name}]\n${att.extractedText}`,
      });
    } else if (att.type !== "image") {
      parts.push({
        type: "text",
        text: `[Attached File: ${att.name} (${att.type})]`,
      });
    }
  }
  return parts;
}

/**
 * Builds image file parts with presigned URLs.
 *
 * @param attachments - Target attachments
 * @returns The resolved result
 * @author Maruf Bepary
 */
function buildImageParts(
  attachments: NonNullable<HistoryMessage["attachments"]>,
): FilePart[] {
  const parts: FilePart[] = [];
  for (const att of attachments) {
    if (att.type === "image" && att.url) {
      parts.push({
        type: "file",
        data: { type: "url", url: att.url },
        mediaType: att.mimeType ?? "image",
      });
    }
  }
  return parts;
}

/**
 * Assembles a user message containing attachments into a ModelMessage.
 *
 * @param m - Target m
 * @returns The resolved result
 * @author Maruf Bepary
 */
function assembleUserMessageWithAttachments(m: HistoryMessage): ModelMessage {
  const attachments = m.attachments!;
  const docParts = buildDocumentAndFileParts(attachments);
  const textParts: TextPart[] =
    typeof m.content === "string" && m.content.trim()
      ? [{ type: "text", text: m.content }]
      : [];
  const imageParts = buildImageParts(attachments);
  const parts = [...docParts, ...textParts, ...imageParts];
  if (parts.length === 0) {
    parts.push({ type: "text", text: "" });
  }

  return {
    role: m.role,
    content:
      parts.length === 1 && parts[0].type === "text"
        ? (parts[0] as TextPart).text
        : parts,
  } as ModelMessage;
}

/**
 * Persisted tool call record stored in message metadata.
 */
type StoredToolCall = { toolCallId: string; toolName: string; args?: unknown };
/**
 * Persisted tool result record stored in message metadata.
 */
type StoredToolResult = { toolCallId: string; result?: unknown };
/**
 * Normalized AI SDK `tool-call` message part.
 */
type ToolCallPart = {
  type: "tool-call";
  toolCallId: string;
  toolName: string;
  input: unknown;
};
/**
 * Normalized AI SDK `tool-result` message part.
 */
type ToolResultPart = {
  type: "tool-result";
  toolCallId: string;
  toolName: string;
  output: { type: "text"; value: string } | { type: "json"; value: unknown };
};

/**
 * Normalizes tool call args/input from string or object.
 *
 * @param tc - Target tc
 * @returns The resolved result
 * @author Maruf Bepary
 */
function parseToolCallInput(tc: StoredToolCall): unknown {
  let parsedInput = tc.args;
  if (typeof parsedInput === "string") {
    try {
      parsedInput = JSON.parse(parsedInput);
    } catch {
      // Keep raw string if parsing fails
    }
  }
  return parsedInput;
}

/**
 * Parses raw tool output into value and JSON flag.
 *
 * @param raw - Raw input data to process
 * @returns The resolved result
 * @author Maruf Bepary
 */
function parseRawOutput(raw: unknown): {
  outputValue: unknown;
  isJson: boolean;
} {
  if (typeof raw === "object" && raw !== null) {
    return { outputValue: raw, isJson: true };
  }
  if (typeof raw === "string") {
    try {
      return { outputValue: JSON.parse(raw), isJson: true };
    } catch {
      return { outputValue: raw, isJson: false };
    }
  }
  return { outputValue: raw, isJson: false };
}

/**
 * Truncates oversized tool result outputs to protect context window.
 *
 * @param outputValue - Target output value
 * @param isJson - Target is json
 * @param raw - Raw input data to process
 * @returns The resolved result
 * @author Maruf Bepary
 */
function truncateLargeOutput(
  outputValue: unknown,
  isJson: boolean,
  raw: unknown,
): string | null {
  if (isJson) {
    const strVal = JSON.stringify(outputValue);
    if (strVal.length > 12000) {
      return strVal.slice(0, 8000) + LARGE_OUTPUT_NOTICE;
    }
    return null;
  }
  if (typeof raw === "string" && raw.length > 8000) {
    return raw.slice(0, 8000) + LARGE_OUTPUT_NOTICE;
  }
  return null;
}

/**
 * Formats a generic tool result payload with size limits and JSON/text handling.
 *
 * @param tc - Target tc
 * @param raw - Raw input data to process
 * @returns The resolved result
 * @author Maruf Bepary
 */
function formatGenericToolResult(
  tc: StoredToolCall,
  raw: unknown,
): ToolResultPart {
  const { outputValue, isJson } = parseRawOutput(raw);
  const truncatedText = truncateLargeOutput(outputValue, isJson, raw);

  if (truncatedText !== null) {
    return {
      type: "tool-result",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output: { type: "text", value: truncatedText },
    };
  }

  return {
    type: "tool-result",
    toolCallId: tc.toolCallId,
    toolName: tc.toolName,
    output: isJson
      ? { type: "json", value: outputValue }
      : { type: "text", value: String(raw ?? "") },
  };
}

/**
 * Resolves raw result value from toolResult object, checking both result and output properties.
 *
 * @param tr - Tool result object containing potential execution payloads
 * @returns Extracted payload or a fallback error object if empty
 * @author Maruf Bepary
 */
function resolveRawToolResult(tr: StoredToolResult | undefined): unknown {
  if (!tr) return { error: "Tool execution did not return a result" };
  if (tr.result !== undefined) return tr.result;
  return { error: "Tool execution did not return a result" };
}

/**
 * Formats subagent delegation tool output with sanitized and capped character limits for model consumption.
 *
 * @param tc - Originating tool call object providing toolCallId and toolName
 * @param raw - Raw delegation output payload to sanitize
 * @returns AI SDK compliant tool-result part
 * @author Maruf Bepary
 */
function formatSubagentResult(
  tc: StoredToolCall,
  raw: unknown,
): ToolResultPart {
  const summary = sanitizeSubagentOutput(raw, 8000);
  return {
    type: "tool-result",
    toolCallId: tc.toolCallId,
    toolName: tc.toolName,
    output: { type: "text", value: summary },
  };
}

/**
 * Formats manage_artifact tool output into a lightweight confirmation message to conserve context tokens.
 *
 * @param tc - Originating tool call object providing toolCallId and toolName
 * @param raw - Raw artifact payload containing metadata such as title and type
 * @returns AI SDK compliant tool-result part
 * @author Maruf Bepary
 */
function formatArtifactResult(
  tc: StoredToolCall,
  raw: unknown,
): ToolResultPart {
  const art = (raw as { artifact?: { title?: string; type?: string } } | null)
    ?.artifact;
  const title = art?.title || "Artifact";
  const type = art?.type || "document";
  return {
    type: "tool-result",
    toolCallId: tc.toolCallId,
    toolName: tc.toolName,
    output: {
      type: "text",
      value: `Artifact "${title}" (${type}) created successfully and presented on canvas.`,
    },
  };
}

/**
 * Formats an individual tool result part for a given tool call.
 *
 * @param tc - Target tc
 * @param toolResultsList - Target tool results list
 * @returns The resolved result
 * @author Maruf Bepary
 */
function formatToolResultPart(
  tc: StoredToolCall,
  toolResultsList: StoredToolResult[],
): ToolResultPart {
  const tr = toolResultsList.find((r) => r.toolCallId === tc.toolCallId);
  const raw = resolveRawToolResult(tr);

  if (tc.toolName === "delegate_task") {
    return formatSubagentResult(tc, raw);
  }

  if (tc.toolName === "manage_artifact") {
    return formatArtifactResult(tc, raw);
  }

  return formatGenericToolResult(tc, raw);
}

/**
 * Builds optional text part for assistant message content.
 *
 * @param content - Text content
 * @returns The resolved result
 * @author Maruf Bepary
 */
function buildAssistantTextPart(content: unknown): TextPart | null {
  if (typeof content === "string" && content.trim()) {
    return { type: "text", text: content };
  }
  return null;
}

const ARTIFACT_BODY_OMITTED_NOTICE =
  "[Omitted from history — current state of active artifacts is in Active Canvas]";
const REDACTED_ARTIFACT_INPUT_KEYS = ["content", "sheets", "text"] as const;

/**
 * Redacts mutable body fields from historical `manage_artifact` tool-call inputs
 * so the model relies on `## Active Canvas` instead of stale pre-edit drafts.
 *
 * @param input - Parsed or raw tool-call input for `manage_artifact`
 * @returns Copy with `content`, `sheets`, and `text` replaced by an omission notice
 * @author Maruf Bepary
 */
export function redactArtifactToolCallInput(input: unknown): unknown {
  // ponytail: Active Canvas keeps the latest 2 artifacts; add on-demand reads only if threads regularly reference 3+ edited artifacts.
  if (typeof input === "string") {
    return ARTIFACT_BODY_OMITTED_NOTICE;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return input;
  }

  const record = input as Record<string, unknown>;
  let changed = false;
  const redacted: Record<string, unknown> = { ...record };

  for (const key of REDACTED_ARTIFACT_INPUT_KEYS) {
    if (key in redacted) {
      redacted[key] = ARTIFACT_BODY_OMITTED_NOTICE;
      changed = true;
    }
  }

  return changed ? redacted : input;
}

/**
 * Builds tool call parts for assistant message.
 *
 * @param toolCalls - List of tool call definitions and arguments
 * @returns The resolved result
 * @author Maruf Bepary
 */
function buildAssistantToolCallParts(
  toolCalls: StoredToolCall[],
): ToolCallPart[] {
  const parts: ToolCallPart[] = [];
  for (const tc of toolCalls) {
    const parsedInput = parseToolCallInput(tc);
    parts.push({
      type: "tool-call",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      input:
        tc.toolName === "manage_artifact"
          ? redactArtifactToolCallInput(parsedInput)
          : parsedInput,
    });
  }
  return parts;
}

/**
 * Reconstructs assistant tool calls and corresponding tool response messages from metadata.
 *
 * @param m - Target m
 * @returns The resolved result
 * @author Maruf Bepary
 */
function assembleAssistantToolMessages(
  m: HistoryMessage,
): ModelMessage[] | null {
  if (m.role !== "assistant" || !m.metadata) {
    return null;
  }

  try {
    const meta = JSON.parse(m.metadata);
    if (!Array.isArray(meta.toolCalls) || meta.toolCalls.length === 0) {
      return null;
    }

    const textPart = buildAssistantTextPart(m.content);
    const callParts = buildAssistantToolCallParts(meta.toolCalls);
    const content = textPart ? [textPart, ...callParts] : callParts;

    const toolResultsList: StoredToolResult[] = Array.isArray(meta.toolResults)
      ? meta.toolResults
      : [];
    const resultParts = (meta.toolCalls as StoredToolCall[]).map((tc) =>
      formatToolResultPart(tc, toolResultsList),
    );

    return [
      { role: "assistant", content } as ModelMessage,
      { role: "tool", content: resultParts } as ModelMessage,
    ];
  } catch (e) {
    log.warn("Failed to parse metadata for history: {error}", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/**
 * Converts raw chat history into Vercel AI SDK-compatible model messages.
 * Handles complex multimodal content assembly:
 * - Document attachments are converted to text parts with labels
 * - Images are placed after text to maintain token efficiency
 * - Assistant messages with tool calls are reconstructed with proper structure
 * - Tool results are attached as tool-role messages for proper model consumption
 *
 * @param messages - Raw history from chat request
 * @returns Messages formatted for Vercel AI SDK (text, images, tool calls, tool results)
 * @author Maruf Bepary
 */
export function assembleModelMessages(
  messages: HistoryMessage[],
): ModelMessage[] {
  return messages.flatMap((m) => {
    // In AI SDK v7, system instructions are supplied via `instructions:` option.
    // Explicit system messages in `messages[]` trigger InvalidPromptError.
    if (m.role === "system") {
      return [];
    }

    if (m.role === "user" && m.attachments && m.attachments.length > 0) {
      return [assembleUserMessageWithAttachments(m)];
    }

    const assistantToolMsgs = assembleAssistantToolMessages(m);
    if (assistantToolMsgs) {
      return assistantToolMsgs;
    }

    return [{ role: m.role, content: m.content } as ModelMessage];
  });
}
