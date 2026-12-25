import type { ToolSet } from "ai";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";
import type { PendingApproval, ToolApprovalMap } from "@/types/tool/approval";

/**
 * Parameters for wrapping a subagent's toolset with sequential human-in-the-loop
 * approval gating.
 */
export interface WrapSubagentToolsWithApprovalParams {
  workerTools: ToolSet;
  toolApprovalMap: ToolApprovalMap;
  subagentId: string;
  subagentName: string;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  assistantMessageId: string;
  abortSignal: AbortSignal;
  emit: (data: ChatStreamEvent) => Promise<void>;
  persistPendingApprovals: (
    approvals: PendingApproval[],
    round: number,
  ) => Promise<void>;
  onApprovalTimeout?: (
    approvals: PendingApproval[],
    round: number,
  ) => Promise<void>;
  getNextRound: () => number;
  maxRounds: number;
  refreshApprovalMap?: () => Promise<ToolApprovalMap>;
}
