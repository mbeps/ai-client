import type { PendingApproval } from "@/types/tool/approval";
import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Transitions a node into `awaiting_tool_approval` with pending tool descriptors. */
export function applyToolApprovalRequiredToNode(
  prev: Record<string, WorkflowNodeRunState>,
  nodeId: string,
  approvals: PendingApproval[],
  gateId?: string,
): Record<string, WorkflowNodeRunState> {
  return {
    ...prev,
    [nodeId]: {
      ...prev[nodeId],
      status: "awaiting_tool_approval",
      pendingToolApprovals: approvals,
      gateId,
    },
  };
}
