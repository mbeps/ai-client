import { DEFERRED_APP_TOOL_NAMES, INTERNAL_TOOL_IDS } from "@/config/tools";
import type { UserModelOption } from "@/hooks/use-user-models";
import { redactArtifactToolCallInput } from "@/lib/chat/assemble-model-messages";
import { estimateAttachmentTokens } from "@/lib/chat/estimate-attachment-tokens";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { sliceThreadFromLatestCompaction } from "@/lib/chat/slice-thread-from-compaction";
import { getInteractiveUiSystemPrompt } from "@/lib/generative-ui/catalog";
import { sanitizeSubagentOutput } from "@/lib/subagents/subagent-dispatch-tool";
import type { Attachment } from "@/types/attachment/attachment";
import type { Message } from "@/types/message/message";

const ZERO_STEP0_SCHEMA_TOOLS = new Set<string>([
  INTERNAL_TOOL_IDS.INTERACTIVE_UI,
  "interactive_ui",
  INTERNAL_TOOL_IDS.MANAGE_SKILL,
  ...DEFERRED_APP_TOOL_NAMES,
]);

const LIGHTWEIGHT_TOOL_TOKEN_WEIGHTS: Record<string, number | undefined> = {
  app_help: 120,
  search_app_tools: 130,
};

/**
 * Estimates step-0 token overhead for registered tool schemas and MCP server metadata.
 * Shared between client context meter and server auto-compaction/budgeting for parity.
 *
 * @param toolNames - Registered tool names or IDs
 * @param mcpServerCount - Number of active MCP servers
 * @returns Estimated tool definitions token count
 * @author Maruf Bepary
 */
export function estimateToolDefinitionsTokens(
  toolNames: readonly string[],
  mcpServerCount = 0,
): number {
  let toolSchemaTokens = 0;
  for (const name of toolNames) {
    if (ZERO_STEP0_SCHEMA_TOOLS.has(name)) continue;
    const weight = Object.hasOwn(LIGHTWEIGHT_TOOL_TOKEN_WEIGHTS, name)
      ? LIGHTWEIGHT_TOOL_TOKEN_WEIGHTS[name]
      : undefined;
    toolSchemaTokens += weight ?? 180;
  }
  return toolSchemaTokens + mcpServerCount * 50;
}

/**
 * Represents context category breakdown.
 *
 * @author Maruf Bepary
 */
export interface ContextCategoryBreakdown {
  systemInstructions: number;
  toolDefinitions: number;
  skills: number;
  messages: number;
  files: number;
  toolResults: number;
  draft: number;
}

/**
 * Represents context usage result.
 *
 * @author Maruf Bepary
 */
export interface ContextUsageResult {
  totalTokens: number;
  maxTokens: number;
  percentage: number;
  displayPercentage: string;
  breakdown: ContextCategoryBreakdown;
  isNearLimit: boolean;
  isExceeded: boolean;
}

/**
 * Represents calculate context params.
 *
 * @author Maruf Bepary
 */
export interface CalculateContextParams {
  thread?: Message[];
  selectedModel?: UserModelOption;
  input?: string;
  draftAttachments?: Attachment[];
  systemPrompt?: string;
  toolNames?: string[];
  mcpServerCount?: number;
  /** Estimated tokens for fully-injected selected skill content (content + bundled files). */
  selectedSkillTokens?: number;
  /** Number of available skills listed in the catalog (lightweight progressive disclosure). */
  availableSkillCount?: number;
  /** Estimated tokens for injected user memories when memory is enabled. */
  memoryTokens?: number;
  /** Estimated tokens for active canvas artifacts injected into system prompt. */
  activeCanvasTokens?: number;
}

/**
 * Estimates token consumption for an individual tool execution result.
 *
 * Handles special-casing for subagent output (sanitized and capped) and
 * artifact management tools, while applying a length bound on generic tool output.
 *
 * @param tr - Tool result object containing the tool name and execution result payload
 * @returns Estimated number of tokens for the tool result
 * @author Maruf Bepary
 */
function estimateSingleToolResultTokens(tr: {
  toolName?: string;
  result?: unknown;
}): number {
  if (tr.toolName === "delegate_task") {
    return estimateTokens(sanitizeSubagentOutput(tr.result, 8000));
  }
  if (tr.toolName === "manage_artifact") {
    const artTitle =
      (tr.result as { artifact?: { title?: string } } | undefined)?.artifact
        ?.title || "Artifact";
    return estimateTokens(`Artifact "${artTitle}" created successfully.`);
  }
  const rawStr =
    typeof tr.result === "string"
      ? tr.result
      : (JSON.stringify(tr.result) ?? "");
  // Cap estimate to bounded representation (max 8000 chars)
  return estimateTokens(rawStr.slice(0, 8000));
}

/**
 * Estimates token consumption for an array of tool call requests and their arguments.
 *
 * @param toolCalls - List of tool call definitions and arguments
 * @returns Total estimated tokens across all tool calls
 * @author Maruf Bepary
 */
function estimateToolCallsTokens(
  toolCalls?: Array<{ toolName?: string; args: unknown }>,
): number {
  if (!toolCalls) return 0;
  let tokens = 0;
  for (const tc of toolCalls) {
    let args = tc.args;
    if (tc.toolName === "manage_artifact") {
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          // Keep raw string so redactArtifactToolCallInput returns the omission notice.
        }
      }
      args = redactArtifactToolCallInput(args);
    }
    tokens += estimateTokens(
      typeof args === "string" ? args : (JSON.stringify(args) ?? ""),
    );
  }
  return tokens;
}

/**
 * Estimates token consumption for an array of tool execution results.
 *
 * @param toolResults - List of tool execution results
 * @returns Total estimated tokens across all tool results
 * @author Maruf Bepary
 */
function estimateToolResultsTokens(
  toolResults?: Array<{ toolName?: string; result?: unknown }>,
): number {
  if (!toolResults) return 0;
  let tokens = 0;
  for (const tr of toolResults) {
    tokens += estimateSingleToolResultTokens(tr);
  }
  return tokens;
}

/**
 * Extracts and calculates token usage for reasoning content and tool data within message metadata.
 *
 * @param metadata - Raw or serialized message metadata
 * @returns Breakdown of reasoning tokens and tool execution tokens
 * @author Maruf Bepary
 */
function estimateMessageMetadataTokens(metadata: string | null | undefined): {
  reasoningTokens: number;
  toolResultsTokens: number;
} {
  if (!metadata) {
    return { reasoningTokens: 0, toolResultsTokens: 0 };
  }

  const parsed = parseMessageMetadata(metadata);
  const reasoningTokens = parsed.reasoning
    ? estimateTokens(parsed.reasoning)
    : 0;
  const toolResultsTokens =
    estimateToolCallsTokens(parsed.toolData?.toolCalls) +
    estimateToolResultsTokens(parsed.toolData?.toolResults);

  return { reasoningTokens, toolResultsTokens };
}

/**
 * Calculates aggregated tokens for messages, file attachments, and tool results across a thread.
 *
 * @param thread - Array of chat messages in the conversation
 * @returns Categorized token counts for thread messages, files, and tool results
 * @author Maruf Bepary
 */
function estimateMessageThreadTokens(thread: Message[]): {
  messagesTokens: number;
  filesTokens: number;
  toolResultsTokens: number;
} {
  let messagesTokens = 0;
  let filesTokens = 0;
  let toolResultsTokens = 0;

  for (const msg of thread) {
    messagesTokens += estimateTokens(msg.content);

    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments) {
        filesTokens += estimateAttachmentTokens(att);
      }
    }

    const metaTokens = estimateMessageMetadataTokens(msg.metadata);
    messagesTokens += metaTokens.reasoningTokens;
    toolResultsTokens += metaTokens.toolResultsTokens;
  }

  return { messagesTokens, filesTokens, toolResultsTokens };
}

/**
 * Calculates the total context window usage and category breakdown for the active chat session.
 *
 * @param params - Input parameters including thread, model, draft input, and attachments
 * @returns Aggregated context usage statistics and category breakdowns
 * @author Maruf Bepary
 */
export function calculateContextUsage(
  params: CalculateContextParams,
): ContextUsageResult {
  const {
    thread = [],
    selectedModel,
    input = "",
    draftAttachments = [],
    systemPrompt = "",
    toolNames = [],
    mcpServerCount = 0,
    selectedSkillTokens = 0,
    availableSkillCount = 0,
    memoryTokens = 0,
    activeCanvasTokens = 0,
  } = params;

  // 1. Context Window Limit (default 128K if not provided)
  const maxTokens = selectedModel?.contextWindow || 128_000;

  // 2. System Instructions
  // Base instructions + assistant/global system prompts + interactive UI catalog prompt (if enabled)
  const isInteractiveUiEnabled =
    toolNames.includes(INTERNAL_TOOL_IDS.INTERACTIVE_UI) ||
    toolNames.includes("interactive_ui");
  const interactiveUiPromptTokens = isInteractiveUiEnabled
    ? estimateTokens(getInteractiveUiSystemPrompt())
    : 0;
  const baseSystemTokens = estimateTokens(systemPrompt) || 120; // Default baseline prompt overhead
  const systemInstructions =
    baseSystemTokens +
    interactiveUiPromptTokens +
    memoryTokens +
    activeCanvasTokens;

  // 3. Tool Definitions
  // Each active tool schema averages ~150-250 tokens in JSON schema definition.
  // Exclude interactive_ui (prompt-based) and deferred workspace tools (0 step-0 tokens).
  const toolDefinitions = estimateToolDefinitionsTokens(
    toolNames,
    mcpServerCount,
  );

  // 4. Skills
  // Selected skills are fully injected into the system prompt (content + bundled files).
  // Available (unselected) skills appear as a lightweight catalog (~50 tokens each).
  const catalogTokens = availableSkillCount * 50;
  const skillsTokens = selectedSkillTokens + catalogTokens;

  // 5. Thread Messages (sliced from latest compaction checkpoint)
  const { compactionSummary, activeMessages } =
    sliceThreadFromLatestCompaction(thread);
  const threadTokens = estimateMessageThreadTokens(activeMessages);
  const summaryTokens = compactionSummary
    ? estimateTokens(compactionSummary)
    : 0;
  const messagesTokens = threadTokens.messagesTokens + summaryTokens;
  const { filesTokens, toolResultsTokens } = threadTokens;

  // 6. Draft Input & Attachments
  let draftTokens = estimateTokens(input);
  for (const att of draftAttachments) {
    draftTokens += estimateAttachmentTokens(att);
  }

  // 7. Totals & Percentages
  const totalTokens =
    systemInstructions +
    toolDefinitions +
    skillsTokens +
    messagesTokens +
    filesTokens +
    toolResultsTokens +
    draftTokens;

  const rawPercent = (totalTokens / maxTokens) * 100;
  const percentage = Math.min(100, Math.round(rawPercent));

  let displayPercentage = `${percentage}%`;
  if (totalTokens > 0 && percentage === 0) {
    displayPercentage = "< 1%";
  }

  const isNearLimit = rawPercent >= 75;
  const isExceeded = rawPercent >= 100;

  return {
    totalTokens,
    maxTokens,
    percentage,
    displayPercentage,
    breakdown: {
      systemInstructions,
      toolDefinitions,
      skills: skillsTokens,
      messages: messagesTokens,
      files: filesTokens,
      toolResults: toolResultsTokens,
      draft: draftTokens,
    },
    isNearLimit,
    isExceeded,
  };
}
