import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Records a completed tool execution result onto a node trace. */
export function applyToolResultToNode(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
  result: {
    toolCallId: string;
    toolName: string;
    result: unknown;
    serverName?: string;
  },
): Record<string, WorkflowNodeRunState> {
  const existing = prev[nodeId] ?? { status: "running" };
  const results = existing.toolResults ?? [];
  const nextCalls = (existing.toolCalls ?? []).map((call) =>
    call.toolCallId === result.toolCallId
      ? { ...call, status: "complete" as const, result: result.result }
      : call,
  );
  return {
    ...prev,
    [nodeId]: {
      ...existing,
      toolCalls: nextCalls,
      toolResults: [...results, result],
    },
  };
}
