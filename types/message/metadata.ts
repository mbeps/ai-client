import type { ToolCall } from "@/types/chat/tool-call";
import type { ToolResult } from "@/types/chat/tool-result";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode, PendingApproval } from "@/types/tool/approval";

/**
 * Token usage data from the AI model response.
 */
export type MessageUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

/**
 * Metadata stored on a conversation compaction checkpoint message.
 */
export type CompactionMetadata = {
  compactedCount: number;
  originalTokens?: number;
  compactedTokens?: number;
  model?: string;
  auto?: boolean;
};

/**
 * Comprehensive metadata parsed from a message's JSON metadata field.
 * Extracts prompt shortcuts, tool invocations, model information, and reasoning in a single pass.
 * Designed to support tree-based message storage with rich context for branching and reconstruction.
 *
 * @typedef {Object} ParsedMessageMetadata
 * @property {Object | null} promptMeta - Prompt shortcut reference, if this message used a prompt template
 * @property {string} promptMeta.promptId - Identifier of the prompt template used
 * @property {string} promptMeta.userContent - User input content for the prompt
 * @property {Object | null} toolData - Tool invocation data, if this message involved tool calls
 * @property {ToolCall[]} toolData.toolCalls - Array of tool calls made during message generation
 * @property {ToolResult[]} toolData.toolResults - Array of tool results returned from execution
 * @property {string | null} modelId - Model identifier (provider + model name), if specified at message time
 * @property {string[] | null} selectedServerIds - Array of MCP server IDs active when message was created
 * @property {string[] | null} selectedTools - Array of tool names explicitly enabled by user
 * @property {string[] | null} selectedKbIds - Array of knowledge base IDs selected for RAG context
 * @property {string | undefined} reasoning - Extended reasoning/thinking output from the model, if available
 * @property {MessageUsage | null} usage - Token usage statistics from the model response
 * @property {string | null} finishReason - Why the model stopped generating (e.g. "stop", "length")
 * @property {number | null} durationMs - Wall-clock generation time in milliseconds
 *
 * @property {boolean | undefined} subagentsEnabled - Whether subagent delegation was enabled for this message
 * @property {string | undefined} subagentModelId - Model identifier used by worker subagents
 * @property {string[] | undefined} subagentIds - Explicitly selected subagent IDs for this message
 * @property {string | undefined} assistantId - Agent/Assistant identifier active for this message (dual-read from agentId ?? assistantId)
 *
 * @author Maruf Bepary
 */
export type ParsedMessageMetadata = {
  promptMeta: {
    promptId: string;
    promptIds: string[];
    userContent: string;
  } | null;
  promptIds?: string[];
  toolData: { toolCalls: ToolCall[]; toolResults: ToolResult[] } | null;
  modelId: string | null;
  selectedServerIds: string[] | null;
  selectedTools: string[] | null;
  selectedKbIds: string[] | null;
  selectedSkillIds: string[] | null;
  reasoning: string | undefined;
  reasoningEffort?: ReasoningEffort;
  usage: MessageUsage | null;
  finishReason: string | null;
  stopped?: boolean;
  stoppedRunId?: string;
  durationMs: number | null;
  subagentsEnabled?: boolean;
  subagentModelId?: string;
  subagentIds?: string[];
  assistantId?: string;
  compaction?: CompactionMetadata;
  approvalMode?: ApprovalMode;
  pendingApprovals: PendingApproval[];
  approvalRound: number;
  parentUserMessageId: string | null;
  uiSnapshots?: Record<string, string>;
};
