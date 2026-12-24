import type { WorkflowRunStatus } from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunHeader}. */
export interface WorkflowRunHeaderProps {
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  progress: number;
  dryRun: boolean;
  viewMode: "graph" | "timeline";
  onViewModeChange: (mode: "graph" | "timeline") => void;
  outputAttachmentIds?: string[];
  attachmentMeta?: Record<string, { url: string; name: string }>;
}
