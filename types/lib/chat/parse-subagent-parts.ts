import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Execution metadata attached to a subagent UIMessage result.
 */
export interface SubagentExecutionMetadata {
  modelId?: string;
  durationMs?: number;
  stepCount?: number;
  maxSteps?: number;
  finishReason?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

/**
 * Normalized subagent execution state for UI rendering.
 */
export interface ParsedSubagentResult {
  reasoningText: string;
  isStreamingReasoning: boolean;
  toolSteps: ToolCallState[];
  textContent: string;
  isStreamingText: boolean;
  hasScratchpadWrite: boolean;
  metadata?: SubagentExecutionMetadata;
}
