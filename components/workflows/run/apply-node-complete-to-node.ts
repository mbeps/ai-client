import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Merges a finalized node runtime payload upon completion or failure. */
export function applyNodeCompleteToNode(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
  state: WorkflowNodeRunState,
): Record<string, WorkflowNodeRunState> {
  const existing = prev[nodeId];
  return {
    ...prev,
    [nodeId]: {
      ...existing,
      ...state,
      toolCalls: state.toolCalls ?? existing?.toolCalls,
      toolResults: state.toolResults ?? existing?.toolResults,
      pendingToolApprovals: undefined,
    },
  };
}
