import type { ModelMessage } from "ai";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { WorkflowRow } from "@/types/db/workflow-schema";
import type { WorkflowApprovalResume } from "@/types/lib/workflows/workflow-tool-approval";
import type { PendingApproval } from "@/types/tool/approval";
import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/** Minimal durable Inngest `step` contract required by workflow execution helpers. */
export interface WorkflowStepTools {
  run: <T>(id: string, fn: () => Promise<T>) => Promise<T>;
  waitForEvent: (
    id: string,
    opts: unknown,
  ) => Promise<{ data?: Record<string, unknown> } | null>;
}

/** Projection of persisted workflow settings needed by node executors. */
export type WorkflowRunExecutionRow = Omit<
  WorkflowRow,
  "userId" | "webhookSecret" | "createdAt" | "updatedAt"
> & {
  userId?: string;
};

/** Outcome of executing a single node inside a durable Inngest `step.run`. */
export type NodeStepOutcome =
  | {
      status: "completed";
      activeHandles: string[];
      nodeState: WorkflowNodeRunState;
      contextEntry: unknown;
      outputAttachmentIds: string[];
      activeArtifact?: ArtifactData | null;
    }
  | {
      status: "awaiting_tool_approval";
      pendingApprovals: PendingApproval[];
      approvalMessages?: ModelMessage[];
    }
  | { status: "cancelled" }
  | { status: "failed" };

/** Static run-level context shared across workflow node executors and gate runners. */
export interface WorkflowExecutionContext {
  runId: string;
  userId: string;
  allNodes: WorkflowNode[];
  workflowRow: WorkflowRunExecutionRow;
  initialData: Record<string, unknown>;
  inputAttachmentIds: string[];
  dryRun: boolean;
  /** Pre-computed KB context strings keyed by sorted ready KB IDs. */
  kbContextByKey?: Record<string, string>;
  emit: (data: WorkflowStreamEvent) => Promise<void>;
}

/** Mutable execution state threaded between workflow nodes. */
export interface WorkflowMutableState {
  contextData: Record<string, unknown>;
  outputAttachmentIds: string[];
  activeArtifact?: ArtifactData | null;
  nodeStates?: Record<string, WorkflowNodeRunState>;
}

/** Parameters for executing a single workflow node. */
export interface ExecuteSingleNodeParams
  extends WorkflowExecutionContext,
    WorkflowMutableState {
  node: WorkflowNode;
  stepIndex: number;
  approvalResume?: WorkflowApprovalResume;
  stepIdPrefix?: string;
}
