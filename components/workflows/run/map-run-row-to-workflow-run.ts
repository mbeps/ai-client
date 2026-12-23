import type { WorkflowRunRow } from "@/drizzle/schemas/workflow-schema";
import type {
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowRunStatus,
} from "@/types/workflows/workflow";

/**
 * Normalizes a database `workflow_run` row into a typed {@link WorkflowRunItem}.
 */
export function mapRunRowToWorkflowRun(row: WorkflowRunRow): WorkflowRunItem {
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
    initialData: (row.initialData as Record<string, unknown>) ?? {},
    nodeStates: (row.nodeStates as Record<string, WorkflowNodeRunState>) ?? {},
    contextData: (row.contextData as Record<string, unknown>) ?? {},
    inputAttachmentIds: row.inputAttachmentIds ?? [],
    outputAttachmentIds: row.outputAttachmentIds ?? [],
    errorMessage: row.errorMessage ?? null,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}
