import type { JobApprovalInfo, JobItem } from "@/types/jobs";
import type { ApprovalDecision } from "@/types/tool/approval";

/**
 * Represents job run card props.
 *
 * @author Maruf Bepary
 */
export interface JobRunCardProps {
  job: JobItem;
  onCancel: (job: JobItem) => void;
  isApproving?: boolean;
  onApproveWorkflowReview?: (
    approval: Extract<JobApprovalInfo, { kind: "workflow-review" }>,
    approved: boolean,
    feedback?: string,
  ) => Promise<void> | void;
  onSubmitToolDecisions?: (
    approval: Extract<JobApprovalInfo, { kind: "workflow-tool" | "chat-tool" }>,
    approved: boolean,
    decisions: ApprovalDecision[],
  ) => Promise<void> | void;
}
