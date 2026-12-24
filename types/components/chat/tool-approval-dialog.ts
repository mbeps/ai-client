import type { ApprovalDecision, PendingApproval } from "@/types/tool/approval";

/**
 * Props for the global sequential {@link ToolApprovalDialog}.
 */
export interface ToolApprovalDialogProps {
  pendingApprovals: PendingApproval[];
  onSubmit: (
    decisions: ApprovalDecision[],
  ) => void | boolean | Promise<void> | Promise<boolean>;
  disabled?: boolean;
}
