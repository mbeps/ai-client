import type {
  WorkflowNode,
  WorkflowNodeRunState,
  WorkflowRunStatus,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunApprovalBanner}. */
export interface WorkflowRunApprovalBannerProps {
  status: WorkflowRunStatus;
  currentNode?: WorkflowNode | null;
  nodeState?: WorkflowNodeRunState;
  hasInteractiveUiGate?: boolean;
  isFormVisible?: boolean;
  onOpenForm?: () => void;
  onSubmitReview: (
    approved: boolean,
    feedback?: string,
  ) => Promise<void> | void;
  onSubmitToolDecisions: (
    approved: boolean,
    toolDecisions: Record<string, boolean>,
  ) => Promise<void> | void;
  isSubmitting: boolean;
}
