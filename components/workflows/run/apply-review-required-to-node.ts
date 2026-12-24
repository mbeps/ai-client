import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Transitions a node into `awaiting_review` before or after execution. */
export function applyReviewRequiredToNode(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
  reviewPhase: "before" | "after",
  gateId?: string,
): Record<string, WorkflowNodeRunState> {
  return {
    ...prev,
    [nodeId]: {
      ...prev[nodeId],
      status: "awaiting_review",
      reviewPhase,
      ...(gateId ? { gateId } : {}),
    },
  };
}
