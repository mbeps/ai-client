import { randomUUID } from "crypto";
import { env } from "@/config/env";
import { sanitizeUiStateRecord } from "@/lib/generative-ui/template-utils";
import { updateActiveWorkflowRun } from "@/lib/workflows/workflow-run-db";
import {
  executeSingleWorkflowNode,
  failWorkflowRun,
} from "@/lib/workflows/workflow-run-helpers";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { ExecuteNodeWithGatesParams } from "@/types/lib/workflows/workflow-run-gates";
import type {
  NodeStepOutcome,
  WorkflowStepTools,
} from "@/types/lib/workflows/workflow-run-helpers";
import type { ApprovalDecision, PendingApproval } from "@/types/tool/approval";
import type {
  WorkflowApprovalConfig,
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/**
 * Resolves human review timing for a workflow node (`before`, `after`, or `none`).
 */
export function resolveNodeReviewGate(
  node: WorkflowNode,
  approvalConfig: WorkflowApprovalConfig,
): "before" | "after" | "none" {
  if (node.data.kind === "ai_step") {
    if (!node.data.requiresReview) return "none";
    if (node.data.reviewTiming) return node.data.reviewTiming;
    return approvalConfig.defaultReviewGate === "before" ? "before" : "after";
  }
  if (node.data.kind === "http_request" && node.data.requiresReview) {
    return "before";
  }
  if (node.data.kind === "render_ui" && node.data.waitForInput === true) {
    return "after";
  }
  return "none";
}

/** Parks the workflow run in an approval-pending state and awaits the corresponding Inngest event. */
async function pauseAndAwaitApprovalEvent(params: {
  step: WorkflowStepTools;
  runId: string;
  nodeId: string;
  nodeStates: Record<string, WorkflowNodeRunState>;
  emit: (data: WorkflowStreamEvent) => Promise<void>;
  pauseStepId: string;
  waitStepId: string;
  timeoutStepId: string;
  pausedStatus: "awaiting_review" | "awaiting_tool_approval";
  buildPausedState: (gateId: string) => WorkflowNodeRunState;
  emitRequiredEvent: (gateId: string) => Promise<void>;
}): Promise<
  | { status: "cancelled" }
  | { status: "timed_out" }
  | {
      status: "received";
      gateId: string;
      evtData: Record<string, unknown> | undefined;
    }
> {
  const {
    step,
    runId,
    nodeId,
    nodeStates,
    emit,
    pauseStepId,
    waitStepId,
    timeoutStepId,
    pausedStatus,
    buildPausedState,
    emitRequiredEvent,
  } = params;

  const gateId = (await step.run(pauseStepId, async () => {
    const nextGateId = randomUUID();
    const pausedState = buildPausedState(nextGateId);
    const paused = await updateActiveWorkflowRun(runId, {
      status: pausedStatus,
      currentNodeId: nodeId,
      nodeStates: { ...nodeStates, [nodeId]: pausedState },
    });
    if (paused.length === 0) return null;
    await emitRequiredEvent(nextGateId);
    return nextGateId;
  })) as string | null;

  if (!gateId) {
    return { status: "cancelled" };
  }

  nodeStates[nodeId] = buildPausedState(gateId);

  const evt = await step.waitForEvent(waitStepId, {
    event: "workflows/run.approved",
    if: `async.data.runId == ${JSON.stringify(runId)} && async.data.nodeId == ${JSON.stringify(nodeId)} && async.data.gateId == ${JSON.stringify(gateId)}`,
    timeout: "7d",
  });

  if (!evt) {
    await step.run(timeoutStepId, async () => {
      await failWorkflowRun(runId, nodeId, "Approval timed out", emit, {
        nodeStates,
      });
    });
    return { status: "timed_out" };
  }

  return { status: "received", gateId, evtData: evt.data };
}

/**
 * Suspends a workflow run for human verification before or after executing a node.
 */
async function awaitHumanReviewGate(params: {
  step: WorkflowStepTools;
  runId: string;
  nodeId: string;
  reviewPhase: "before" | "after";
  nodeStates: Record<string, WorkflowNodeRunState>;
  emit: (data: WorkflowStreamEvent) => Promise<void>;
  stepIdPrefix?: string;
}): Promise<
  | { approved: true; userInput?: Record<string, unknown> }
  | { approved: false; status: "cancelled" | "rejected" | "failed" }
> {
  const {
    step,
    runId,
    nodeId,
    reviewPhase,
    nodeStates,
    emit,
    stepIdPrefix = "",
  } = params;

  const waitRes = await pauseAndAwaitApprovalEvent({
    step,
    runId,
    nodeId,
    nodeStates,
    emit,
    pauseStepId: `${stepIdPrefix}pause-${reviewPhase}-review-${nodeId}`,
    waitStepId: `${stepIdPrefix}wait-${reviewPhase}-review-${nodeId}`,
    timeoutStepId: `${stepIdPrefix}timeout-${reviewPhase}-review-${nodeId}`,
    pausedStatus: "awaiting_review",
    buildPausedState: (nextGateId) => ({
      ...nodeStates[nodeId],
      status: "awaiting_review",
      reviewPhase,
      gateId: nextGateId,
    }),
    emitRequiredEvent: (nextGateId) =>
      emit({
        type: "workflow-review-required",
        runId,
        nodeId,
        reviewPhase,
        gateId: nextGateId,
      }),
  });

  if (waitRes.status !== "received") {
    return {
      approved: false,
      status: waitRes.status === "cancelled" ? "cancelled" : "failed",
    };
  }

  const { gateId, evtData } = waitRes;
  const matchesGate = evtData?.nodeId === nodeId && evtData?.gateId === gateId;
  if (!matchesGate || evtData?.approved !== true) {
    const rejected = matchesGate && evtData?.approved === false;
    const message = rejected
      ? "Rejected by reviewer"
      : "Invalid approval event";
    await step.run(
      `${stepIdPrefix}reject-${reviewPhase}-review-${nodeId}`,
      async () => {
        await failWorkflowRun(runId, nodeId, message, emit, { nodeStates });
      },
    );
    return { approved: false, status: rejected ? "rejected" : "failed" };
  }

  const resumed = await step.run(
    `${stepIdPrefix}resume-${reviewPhase}-review-${nodeId}`,
    async () => {
      const updated = await updateActiveWorkflowRun(runId, {
        status: "running",
      });
      return updated.length > 0;
    },
  );

  if (!resumed) {
    return { approved: false, status: "cancelled" };
  }

  const rawUserInput = evtData?.userInput;
  const userInput =
    rawUserInput &&
    typeof rawUserInput === "object" &&
    !Array.isArray(rawUserInput)
      ? sanitizeUiStateRecord(rawUserInput as Record<string, unknown>)
      : undefined;

  return { approved: true, userInput };
}

/** Maps user approval event decisions onto the pending tool approval records. */
function mapToolApprovalDecisions(
  pendingApprovals: PendingApproval[],
  evtData: {
    approved?: boolean;
    toolDecisions?: Array<{ approvalId: string; approved: boolean }>;
  },
): ApprovalDecision[] | null {
  if (evtData.approved === false) {
    return pendingApprovals.map((approval) => ({
      approvalId: approval.approvalId,
      approved: false,
    }));
  }

  const decisionMap = new Map(
    (evtData.toolDecisions ?? []).map((d) => [d.approvalId, d.approved]),
  );
  for (const approval of pendingApprovals) {
    if (typeof decisionMap.get(approval.approvalId) !== "boolean") {
      return null;
    }
  }
  return pendingApprovals.map((approval) => ({
    approvalId: approval.approvalId,
    approved: decisionMap.get(approval.approvalId)!,
  }));
}

/**
 * Repeats durable wait-and-resume cycles whenever an AI step intercepts tool calls requiring approval.
 */
async function resolvePendingToolApprovalLoop(
  params: ExecuteNodeWithGatesParams & { outcome: NodeStepOutcome },
): Promise<NodeStepOutcome | { status: "rejected" }> {
  const { step, runId, node, nodeStates, emit, stepIdPrefix = "" } = params;

  let outcome = params.outcome;
  let approvalRound = 0;

  while (outcome.status === "awaiting_tool_approval") {
    if (approvalRound >= env.CHAT_MAX_APPROVAL_ROUNDS) {
      await step.run(
        `${stepIdPrefix}max-tool-approval-rounds-${node.id}`,
        async () => {
          await failWorkflowRun(
            runId,
            node.id,
            "Maximum tool approval rounds exceeded",
            emit,
            { nodeStates },
          );
        },
      );
      return { status: "failed" };
    }
    const pendingApprovals = outcome.pendingApprovals;
    const approvalMessages = outcome.approvalMessages ?? [];
    const waitRes = await pauseAndAwaitApprovalEvent({
      step,
      runId,
      nodeId: node.id,
      nodeStates,
      emit,
      pauseStepId: `${stepIdPrefix}pause-tool-approval-${node.id}-${approvalRound}`,
      waitStepId: `${stepIdPrefix}wait-tool-approval-${node.id}-${approvalRound}`,
      timeoutStepId: `${stepIdPrefix}timeout-tool-approval-${node.id}-${approvalRound}`,
      pausedStatus: "awaiting_tool_approval",
      buildPausedState: (nextGateId) => ({
        ...nodeStates[node.id],
        status: "awaiting_tool_approval",
        pendingToolApprovals: pendingApprovals,
        gateId: nextGateId,
      }),
      emitRequiredEvent: (nextGateId) =>
        emit({
          type: "workflow-tool-approval-required",
          runId,
          nodeId: node.id,
          approvals: pendingApprovals,
          gateId: nextGateId,
        }),
    });

    if (waitRes.status === "cancelled") {
      return { status: "cancelled" };
    }
    if (waitRes.status === "timed_out") {
      return { status: "failed" };
    }

    const evtData = waitRes.evtData as
      | {
          nodeId?: string;
          gateId?: string;
          approved?: boolean;
          stopRun?: true;
          toolDecisions?: Array<{ approvalId: string; approved: boolean }>;
        }
      | undefined;

    const matchesGate =
      evtData &&
      evtData.nodeId === node.id &&
      evtData.gateId === waitRes.gateId &&
      typeof evtData.approved === "boolean";

    const hasPositiveDecision = Boolean(
      evtData?.toolDecisions?.some((d) => d.approved === true),
    );
    if (
      matchesGate &&
      evtData.stopRun === true &&
      evtData.approved === false &&
      !hasPositiveDecision
    ) {
      nodeStates[node.id] = {
        ...nodeStates[node.id],
        pendingToolApprovals: undefined,
        gateId: undefined,
      };
      await step.run(
        `${stepIdPrefix}reject-tool-approval-${node.id}-${approvalRound}`,
        async () => {
          await failWorkflowRun(runId, node.id, "Rejected by reviewer", emit, {
            nodeStates,
          });
        },
      );
      return { status: "rejected" };
    }

    const resumedDecisions =
      matchesGate && evtData.stopRun !== true
        ? mapToolApprovalDecisions(pendingApprovals, evtData)
        : null;

    if (!resumedDecisions) {
      await step.run(
        `${stepIdPrefix}invalid-tool-approval-${node.id}-${approvalRound}`,
        async () => {
          await failWorkflowRun(
            runId,
            node.id,
            "Invalid tool approval event",
            emit,
            { nodeStates },
          );
        },
      );
      return { status: "failed" };
    }

    outcome = (await step.run(
      `${stepIdPrefix}resume-node-${node.id}-${approvalRound}`,
      async () => {
        const resumed = await updateActiveWorkflowRun(runId, {
          status: "running",
        });

        if (resumed.length === 0) {
          return { status: "cancelled" } satisfies NodeStepOutcome;
        }

        return executeSingleWorkflowNode({
          ...params,
          approvalResume: {
            messages: approvalMessages,
            pendingApprovals,
            decisions: resumedDecisions,
          },
        });
      },
    )) as NodeStepOutcome;
    approvalRound += 1;
  }

  return outcome;
}

/**
 * Executes a single node with its pre/post human review gates, tool approval loop,
 * state updates, and DB/realtime checkpointing. Shared by top-level DAG and loop body runs.
 */
export async function executeNodeWithGates(
  params: ExecuteNodeWithGatesParams,
): Promise<
  | {
      status: "completed";
      activeHandles: string[];
      nodeState: WorkflowNodeRunState;
      contextEntry: unknown;
      outputAttachmentIds: string[];
      activeArtifact: ArtifactData | null;
    }
  | { status: "cancelled" }
  | { status: "failed" }
  | { status: "rejected" }
> {
  const {
    step,
    runId,
    node,
    workflowRow,
    contextData,
    activeArtifact,
    nodeStates,
    emit,
    stepIdPrefix = "",
  } = params;

  const reviewGate = resolveNodeReviewGate(node, workflowRow.approvalConfig);
  if (reviewGate === "before") {
    const gateRes = await awaitHumanReviewGate({
      step,
      runId,
      nodeId: node.id,
      reviewPhase: "before",
      nodeStates,
      emit,
      stepIdPrefix,
    });
    if (!gateRes.approved) return { status: gateRes.status };
  }

  const executeStepId = stepIdPrefix
    ? `${stepIdPrefix}node-${node.id}`
    : `execute-node-${node.id}`;
  const initialOutcome = (await step.run(executeStepId, async () =>
    executeSingleWorkflowNode(params),
  )) as NodeStepOutcome;

  const outcome = await resolvePendingToolApprovalLoop({
    ...params,
    outcome: initialOutcome,
  });

  if (outcome.status === "cancelled") {
    return { status: "cancelled" };
  }
  if (outcome.status === "rejected") {
    return { status: "rejected" };
  }
  if (outcome.status !== "completed") {
    return { status: "failed" };
  }

  nodeStates[node.id] = outcome.nodeState;
  contextData[node.data.variableName] = outcome.contextEntry;

  const checkpointStepId = `${stepIdPrefix}checkpoint-node-${node.id}`;
  await step.run(checkpointStepId, async () => {
    await updateActiveWorkflowRun(runId, {
      currentNodeId: node.id,
      nodeStates,
      contextData,
      outputAttachmentIds: outcome.outputAttachmentIds,
    });
    await emit({
      type: "workflow-node-complete",
      runId,
      nodeId: node.id,
      state: outcome.nodeState,
      outputAttachmentIds: outcome.outputAttachmentIds,
    });
  });

  if (reviewGate === "after") {
    const gateRes = await awaitHumanReviewGate({
      step,
      runId,
      nodeId: node.id,
      reviewPhase: "after",
      nodeStates,
      emit,
      stepIdPrefix,
    });
    if (!gateRes.approved) return { status: gateRes.status };

    if (gateRes.userInput !== undefined) {
      outcome.nodeState = {
        ...outcome.nodeState,
        userInput: gateRes.userInput,
      };
      outcome.contextEntry =
        outcome.contextEntry &&
        typeof outcome.contextEntry === "object" &&
        !Array.isArray(outcome.contextEntry)
          ? {
              ...(outcome.contextEntry as Record<string, unknown>),
              userInput: gateRes.userInput,
            }
          : {
              value: outcome.contextEntry,
              userInput: gateRes.userInput,
            };
      contextData[node.data.variableName] = outcome.contextEntry;
    }

    nodeStates[node.id] = outcome.nodeState;
    await step.run(
      `${stepIdPrefix}restore-after-review-${node.id}`,
      async () => {
        await updateActiveWorkflowRun(
          runId,
          gateRes.userInput !== undefined
            ? { nodeStates, contextData }
            : { nodeStates },
        );
        await emit({
          type: "workflow-node-complete",
          runId,
          nodeId: node.id,
          state: outcome.nodeState,
          outputAttachmentIds: outcome.outputAttachmentIds,
        });
      },
    );
  }

  return {
    status: "completed",
    activeHandles: outcome.activeHandles,
    nodeState: outcome.nodeState,
    contextEntry: outcome.contextEntry,
    outputAttachmentIds: outcome.outputAttachmentIds,
    activeArtifact: outcome.activeArtifact ?? activeArtifact,
  };
}
