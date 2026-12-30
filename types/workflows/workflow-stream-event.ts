import type { StreamErrorEvent } from "@/types/error/stream-error-event";
import type { PendingApproval } from "@/types/tool/approval";
import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Discriminated union of events emitted over a workflow execution stream. */
export type WorkflowStreamEvent =
  | { type: "workflow-start"; runId: string }
  | {
      type: "workflow-node-start";
      runId: string;
      nodeId: string;
      nodeName: string;
      nodeType: string;
    }
  | {
      type: "workflow-node-skipped";
      runId: string;
      nodeId: string;
    }
  | {
      type: "tool-call";
      nodeId?: string;
      toolCallId: string;
      toolName: string;
      args: unknown;
      serverName?: string;
    }
  | {
      type: "tool-result";
      nodeId?: string;
      toolCallId: string;
      toolName: string;
      result: unknown;
      serverName?: string;
    }
  | {
      type: "workflow-review-required";
      runId: string;
      nodeId: string;
      reviewPhase: "before" | "after";
      gateId?: string;
    }
  | {
      type: "workflow-tool-approval-required";
      runId: string;
      nodeId: string;
      approvals: PendingApproval[];
      gateId?: string;
    }
  | {
      type: "workflow-node-complete";
      runId: string;
      nodeId: string;
      state: WorkflowNodeRunState;
      outputAttachmentIds?: string[];
    }
  | {
      type: "workflow-complete";
      runId: string;
      outputAttachmentIds: string[];
    }
  | (StreamErrorEvent & { nodeId?: string });
