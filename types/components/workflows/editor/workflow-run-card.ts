import type { WorkflowRunItem } from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunCard}. */
export interface WorkflowRunCardProps {
  run: WorkflowRunItem;
  workflowId: string;
}
