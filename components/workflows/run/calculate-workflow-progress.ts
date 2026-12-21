import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Computes completion percentage across workflow nodes. */
export function calculateWorkflowProgress(
  status: string,
  nodeStates: Record<string, WorkflowNodeRunState>,
  nodeCount: number,
): number {
  if (status === "completed") return 100;
  if (nodeCount <= 0) return 0;
  const finished = Object.values(nodeStates).filter(
    (state) => state.status === "completed" || state.status === "skipped",
  ).length;
  return Math.min(100, (finished / nodeCount) * 100);
}
