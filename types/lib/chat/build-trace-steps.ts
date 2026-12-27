import type { ToolCall } from "@/types/chat/tool-call";
import type { ToolResult } from "@/types/chat/tool-result";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/** Normalized step displayed in an assistant message's execution trace. */
export type TraceStep =
  | {
      kind: "reasoning";
      key: "reasoning";
      text: string;
      running: boolean;
    }
  | {
      kind: "tool";
      key: string;
      toolCallId: string;
      toolName: string;
      serverName?: string;
      isMcp: boolean;
      args: unknown;
      result?: unknown;
      state: "running" | "done" | "error" | "denied";
    }
  | {
      kind: "subagent";
      key: string;
      toolCallId: string;
      role: string;
      agentId?: string;
      agentName?: string;
      taskBrief: string;
      inputData?: string;
      result?: unknown;
      state: "running" | "done" | "error" | "denied";
    };

/** Inputs used to construct ordered trace steps for a message. */
export interface BuildTraceStepsParams {
  reasoning?: string;
  isStreamingReasoning?: boolean;
  activeToolCalls?: ToolCallState[];
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
  pendingApprovals?: PendingApproval[];
}
