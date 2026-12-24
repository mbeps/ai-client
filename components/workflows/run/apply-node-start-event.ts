import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Marks a node as actively running cleanly while preserving prior tool traces. */
export function applyNodeStartEvent(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
): Record<string, WorkflowNodeRunState> {
  return {
    ...prev,
    [nodeId]: {
      ...prev[nodeId],
      status: "running",
      startedAt: prev[nodeId]?.startedAt ?? new Date().toISOString(),
    },
  };
}
