import { eq } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import {
  workflow,
  workflowEdge,
  workflowNode,
  workflowRun,
} from "@/drizzle/schemas/workflow-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { inngest } from "@/lib/inngest/client";
import { workflowRunChannel } from "@/lib/inngest/workflow-run-channel";
import { getLogger } from "@/lib/logger";
import {
  isUserStorageFull,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";
import {
  extractLoopBodyMap,
  isInactiveTriggerNode,
  resolveNodeExecutionEligibility,
  validateAndSortWorkflowGraph,
  WorkflowGraphError,
} from "@/lib/workflows/dag-planner";
import { executeLoopNode } from "@/lib/workflows/execute-loop-node";
import { prefetchWorkflowKbContexts } from "@/lib/workflows/prefetch-workflow-kb-contexts";
import {
  failWorkflowRun,
  updateActiveWorkflowRun,
} from "@/lib/workflows/workflow-run-db";
import { executeNodeWithGates } from "@/lib/workflows/workflow-run-gates";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  WorkflowExecutionContext,
  WorkflowStepTools,
} from "@/types/lib/workflows/workflow-run-helpers";
import type {
  LoopNodeData,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

const log = getLogger(["app", "inngest", "workflow", "run"]);

/** Loads a workflow run and its graph definition from the database, throwing if invalid. */
async function loadAndValidateWorkflowGraph(runId: string) {
  const [runRow] = await db
    .select()
    .from(workflowRun)
    .where(eq(workflowRun.id, runId));
  if (!runRow) throw new Error(`Workflow run ${runId} not found`);

  const [wfRow] = await db
    .select()
    .from(workflow)
    .where(eq(workflow.id, runRow.workflowId));
  if (!wfRow) {
    throw new NonRetriableError(`Workflow ${runRow.workflowId} not found`);
  }

  const [nodeRows, edgeRows] = await Promise.all([
    db.select().from(workflowNode).where(eq(workflowNode.workflowId, wfRow.id)),
    db.select().from(workflowEdge).where(eq(workflowEdge.workflowId, wfRow.id)),
  ]);

  const nodes: WorkflowNode[] = nodeRows.map((n) => ({
    id: n.id,
    type: n.type,
    name: n.name,
    position: n.position,
    data: n.data,
  }));
  const edges: WorkflowEdge[] = edgeRows.map((e) => ({
    id: e.id,
    sourceNodeId: e.sourceNodeId,
    targetNodeId: e.targetNodeId,
    sourceHandle: e.sourceHandle,
    targetHandle: e.targetHandle,
  }));

  let sortedNodes: WorkflowNode[];
  let loopBodyMap: Map<string, Set<string>>;
  try {
    sortedNodes = validateAndSortWorkflowGraph(nodes, edges);
    loopBodyMap = extractLoopBodyMap(nodes, edges);
  } catch (err) {
    if (err instanceof WorkflowGraphError) {
      throw new NonRetriableError(err.message);
    }
    throw err;
  }

  const serializedLoopBodyMap: Record<string, string[]> = {};
  for (const [loopId, bodyIds] of loopBodyMap.entries()) {
    serializedLoopBodyMap[loopId] = Array.from(bodyIds);
  }

  return { runRow, wfRow, sortedNodes, edges, serializedLoopBodyMap };
}

/** Records a skipped status for a workflow node and any nested body nodes. */
async function skipWorkflowNodeWithBody(params: {
  step: WorkflowStepTools;
  runId: string;
  nodeId: string;
  loopBodyMap: Map<string, Set<string>>;
  skippedNodeIds: Set<string>;
  nodeStates: Record<string, WorkflowNodeRunState>;
  emit: (data: WorkflowStreamEvent) => Promise<void>;
}): Promise<void> {
  const { step, runId, nodeId, loopBodyMap, skippedNodeIds, nodeStates, emit } =
    params;

  skippedNodeIds.add(nodeId);
  nodeStates[nodeId] = { status: "skipped" };
  const bodyIds = loopBodyMap.get(nodeId);
  if (bodyIds) {
    for (const bodyId of bodyIds) {
      skippedNodeIds.add(bodyId);
      nodeStates[bodyId] = { status: "skipped" };
    }
  }
  await step.run(`skip-node-${nodeId}`, async () => {
    await updateActiveWorkflowRun(runId, { nodeStates });
    await emit({ type: "workflow-node-skipped", runId, nodeId });
    if (bodyIds) {
      for (const bodyId of bodyIds) {
        await emit({
          type: "workflow-node-skipped",
          runId,
          nodeId: bodyId,
        });
      }
    }
  });
}

/** Persists the terminal status and outputs for a completed or failed workflow run. */
async function finalizeWorkflowRun(params: {
  step: WorkflowStepTools;
  runId: string;
  outputAttachmentIds: string[];
  emit: (data: WorkflowStreamEvent) => Promise<void>;
}): Promise<{ success: boolean; cancelled?: boolean; completed?: boolean }> {
  const { step, runId, outputAttachmentIds, emit } = params;
  const completed = await step.run("finalize-workflow-run", async () => {
    const updated = await updateActiveWorkflowRun(runId, {
      status: "completed",
      currentNodeId: null,
      outputAttachmentIds,
    });

    if (updated.length === 0) {
      return false;
    }

    await emit({
      type: "workflow-complete",
      runId,
      outputAttachmentIds,
    });
    return true;
  });

  if (!completed) {
    return { success: false, cancelled: true };
  }
  return { success: true, completed: true };
}

/**
 * Durable Inngest workflow execution engine supporting branch-aware DAG topological sorting,
 * `if_condition` branch pruning, `http_request` nodes, `ai_step` nodes, and human/tool approvals.
 */
export const executeWorkflowRun = inngest.createFunction(
  {
    id: "run-workflow-automation",
    retries: 0,
    concurrency: [{ key: "event.data.runId", limit: 1 }],
    triggers: [{ event: "workflows/execute.run" }],
    cancelOn: [
      {
        event: "workflows/run.cancel",
        if: "async.data.runId == event.data.runId",
      },
    ],
    onFailure: async ({ event, error }) => {
      const { runId } = event.data.event.data as { runId?: string };
      if (!runId) return;
      const appErr =
        error instanceof NonRetriableError ||
        error instanceof WorkflowGraphError ||
        (error instanceof Error && error.name === "WorkflowGraphError")
          ? { code: ERROR_CODE.INVALID_INPUT, message: error.message }
          : toAppError(error);
      const ch = workflowRunChannel({ runId });
      await failWorkflowRun(
        runId,
        undefined,
        appErr.message,
        async (data) => {
          await inngest.realtime.publish(ch.progress, data).catch(() => {});
        },
        { code: appErr.code },
      );
    },
  },
  async ({ event, step }) => {
    const { runId, userId } = event.data as {
      runId: string;
      workflowId: string;
      userId: string;
    };
    const stepTools = step as unknown as WorkflowStepTools;
    const wfCh = workflowRunChannel({ runId });

    const emit = async (data: WorkflowStreamEvent) => {
      try {
        await inngest.realtime.publish(wfCh.progress, data);
      } catch (err) {
        log.warn("Failed to publish workflow realtime event", {
          runId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    };

    const init = await step.run("initialize-workflow-run", async () => {
      const loaded = await loadAndValidateWorkflowGraph(runId);

      if (await isUserStorageFull(userId)) {
        await failWorkflowRun(runId, undefined, STORAGE_LIMIT_MESSAGE, emit, {
          code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
        });
        return { cancelled: true as const, rejected: true as const };
      }

      const initialized = await updateActiveWorkflowRun(runId, {
        status: "running",
        errorMessage: null,
      });

      if (initialized.length === 0) {
        return { cancelled: true as const };
      }

      const kbContextByKey = await prefetchWorkflowKbContexts({
        ownerId: loaded.wfRow.userId ?? userId,
        actorId: userId,
        workflowRow: loaded.wfRow,
        nodes: loaded.sortedNodes,
      });

      await emit({ type: "workflow-start", runId });
      return { cancelled: false as const, ...loaded, kbContextByKey };
    });

    if ("rejected" in init && init.rejected) {
      return { success: false, rejected: true };
    }
    if (init.cancelled) {
      return { success: false, cancelled: true };
    }

    const {
      runRow,
      wfRow,
      sortedNodes,
      edges,
      serializedLoopBodyMap,
      kbContextByKey,
    } = init;
    const loopBodyMap = new Map<string, Set<string>>(
      Object.entries(serializedLoopBodyMap).map(([k, v]) => [k, new Set(v)]),
    );
    const allLoopBodyNodeIds = new Set(
      Array.from(loopBodyMap.values()).flatMap((s) => Array.from(s)),
    );

    const runCtx: WorkflowExecutionContext = {
      runId,
      userId,
      allNodes: sortedNodes,
      workflowRow: wfRow,
      initialData: runRow.initialData ?? {},
      inputAttachmentIds: runRow.inputAttachmentIds ?? [],
      dryRun: runRow.dryRun,
      kbContextByKey,
      emit,
    };

    const nodeStates: Record<string, WorkflowNodeRunState> = {
      ...(runRow.nodeStates ?? {}),
    };
    const contextData: Record<string, unknown> = {
      ...(runRow.contextData ?? {}),
    };
    const activeHandlesByNode = new Map<string, Set<string>>();
    const skippedNodeIds = new Set<string>();
    let outputAttachmentIds: string[] = [...(runRow.outputAttachmentIds ?? [])];
    let activeArtifact: ArtifactData | null = null;

    const scheduleMeta = runRow.initialData?.schedule as
      | { nodeId?: unknown }
      | undefined;
    const activeScheduleNodeId =
      typeof scheduleMeta?.nodeId === "string"
        ? scheduleMeta.nodeId
        : undefined;

    for (let idx = 0; idx < sortedNodes.length; idx++) {
      const node = sortedNodes[idx];
      if (allLoopBodyNodeIds.has(node.id)) {
        continue;
      }

      const eligibility = isInactiveTriggerNode(
        node,
        runRow.triggerType,
        activeScheduleNodeId,
      )
        ? "skip"
        : resolveNodeExecutionEligibility(
            node.id,
            edges,
            activeHandlesByNode,
            skippedNodeIds,
          );

      if (eligibility === "skip") {
        await skipWorkflowNodeWithBody({
          step: stepTools,
          runId,
          nodeId: node.id,
          loopBodyMap,
          skippedNodeIds,
          nodeStates,
          emit,
        });
        continue;
      }

      const outcome:
        | {
            status: "completed";
            activeHandles?: string[];
            outputAttachmentIds: string[];
            activeArtifact: ArtifactData | null;
          }
        | { status: "cancelled" }
        | { status: "failed" }
        | { status: "rejected" } =
        node.type === "loop" && node.data.kind === "loop"
          ? await executeLoopNode({
              ...runCtx,
              step: stepTools,
              node: node as WorkflowNode & { data: LoopNodeData },
              sortedNodes,
              edges,
              loopBodyMap,
              contextData,
              outputAttachmentIds,
              activeArtifact,
              nodeStates,
            })
          : await executeNodeWithGates({
              ...runCtx,
              step: stepTools,
              node,
              stepIndex: idx,
              contextData,
              outputAttachmentIds,
              activeArtifact,
              nodeStates,
            });

      const status = outcome.status;
      switch (status) {
        case "cancelled":
          return { success: false, cancelled: true };
        case "rejected":
          return { success: false, rejected: true };
        case "failed":
          throw new NonRetriableError("Workflow node execution failed");
        case "completed":
          break;
        default:
          status satisfies never;
          throw new Error("Unhandled workflow node outcome");
      }

      activeHandlesByNode.set(
        node.id,
        new Set("activeHandles" in outcome ? outcome.activeHandles : ["done"]),
      );
      outputAttachmentIds = outcome.outputAttachmentIds;
      activeArtifact = outcome.activeArtifact ?? activeArtifact;
    }

    return finalizeWorkflowRun({
      step: stepTools,
      runId,
      outputAttachmentIds,
      emit,
    });
  },
);
