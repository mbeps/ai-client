import type { ModelMessage } from "ai";
import type { ApprovalDecision, PendingApproval } from "@/types/tool/approval";

/** Durable resume state passed back into `executeAiStepNode` after user approval. */
export interface WorkflowApprovalResume {
  messages: ModelMessage[];
  pendingApprovals: PendingApproval[];
  decisions: ApprovalDecision[];
}
