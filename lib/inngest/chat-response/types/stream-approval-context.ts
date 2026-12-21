/** Approval-round metadata required to identify and bound streamed tool approvals. */
export interface StreamApprovalContext {
  toolServerIdMap?: Record<string, string>;
  round: number;
  maxRounds?: number;
}
