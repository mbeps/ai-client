import type {
  WorkflowRunRow,
  WorkflowRunSummaryRow,
} from "@/types/db/workflow-schema";
import type {
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowRunStatus,
} from "@/types/workflows/workflow";

/**
 * Normalizes a database `workflow_run` full or summary row into a typed {@link WorkflowRunItem}.
 */
export function mapRunRowToWorkflowRun(
  row:
    | WorkflowRunRow
    | (WorkflowRunSummaryRow &
        Partial<
          Pick<WorkflowRunRow, "initialData" | "nodeStates" | "contextData">
        >),
): WorkflowRunItem {
  return {
    id: row.id,
    workflowId: row.workflowId,
    userId: row.userId,
    triggerType:
      row.triggerType === "webhook" || row.triggerType === "schedule"
        ? row.triggerType
        : "manual",
    status: row.status as WorkflowRunStatus,
    currentNodeId: row.currentNodeId ?? null,
    dryRun: Boolean(row.dryRun),
    initialData: (row.initialData as Record<string, unknown> | undefined) ?? {},
    nodeStates:
      (row.nodeStates as Record<string, WorkflowNodeRunState> | undefined) ??
      {},
    contextData: (row.contextData as Record<string, unknown> | undefined) ?? {},
    inputAttachmentIds: row.inputAttachmentIds ?? [],
    outputAttachmentIds: row.outputAttachmentIds ?? [],
    errorMessage: row.errorMessage ?? null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}
