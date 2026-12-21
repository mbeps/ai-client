import type { ToolCallState } from "@/types/tool/tool-call";
import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Appends or deduplicates an active tool call on a node trace. */
export function applyToolCallToNode(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
  call: {
    toolCallId: string;
    toolName: string;
    args: unknown;
    serverName?: string;
  },
): Record<string, WorkflowNodeRunState> {
  const existing = prev[nodeId] ?? { status: "running" };
  const calls = existing.toolCalls ?? [];
  if (calls.some((c) => c.toolCallId === call.toolCallId)) {
    return prev;
  }
  const nextCall: ToolCallState = {
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    args: call.args,
    serverName: call.serverName,
    status: "calling",
  };
  return {
    ...prev,
    [nodeId]: {
      ...existing,
      toolCalls: [...calls, nextCall],
    },
  };
}
