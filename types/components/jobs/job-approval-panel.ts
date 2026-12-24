import type { JobApprovalInfo } from "@/types/jobs";
import type { ApprovalDecision } from "@/types/tool/approval";

/**
 * Props for {@link JobApprovalPanel}.
 */
export interface JobApprovalPanelProps {
  approval: JobApprovalInfo;
  isSubmitting: boolean;
  onApproveWorkflowReview: (
    approval: Extract<JobApprovalInfo, { kind: "workflow-review" }>,
    approved: boolean,
    feedback?: string,
  ) => Promise<void> | void;
  onSubmitToolDecisions: (
    approval: Extract<JobApprovalInfo, { kind: "workflow-tool" | "chat-tool" }>,
    approved: boolean,
    decisions: ApprovalDecision[],
  ) => Promise<void> | void;
}
