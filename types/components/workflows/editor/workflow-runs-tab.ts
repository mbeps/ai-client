import type { WorkflowRunItem } from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunsTab}. */
export interface WorkflowRunsTabProps {
  runs: WorkflowRunItem[];
  workflowId: string;
  isLoading?: boolean;
}
