import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Marks an unvisited branch node as skipped. */
export function applyNodeSkippedEvent(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
): Record<string, WorkflowNodeRunState> {
  return {
    ...prev,
    [nodeId]: {
      ...prev[nodeId],
      status: "skipped",
    },
  };
}
