import { resolveWorkflowTemplateValue } from "@/lib/workflows/compile-template";
import { resolveNodeExecutionEligibility } from "@/lib/workflows/dag-planner";
import { updateActiveWorkflowRun } from "@/lib/workflows/workflow-run-db";
import { executeNodeWithGates } from "@/lib/workflows/workflow-run-gates";
import {
  failWorkflowRun,
  type WorkflowExecutionContext,
  type WorkflowMutableState,
  type WorkflowStepTools,
} from "@/lib/workflows/workflow-run-helpers";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  LoopNodeData,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

const MAX_LOOP_ITERATIONS = 50;
const DEFAULT_MAX_LOOP_ITERATIONS = 20;

function resolveLoopItems(
  loopData: LoopNodeData,
  initialData: Record<string, unknown>,
  contextData: Record<string, unknown>,
): { ok: true; items: unknown[] } | { ok: false; errorMessage: string } {
  if (loopData.mode === "for_each") {
    const resolved = resolveWorkflowTemplateValue(
      loopData.itemsTemplate ?? "",
      { ...initialData, ...contextData },
    );
    if (!Array.isArray(resolved)) {
      return {
        ok: false,
        errorMessage: `expected an array from "${loopData.itemsTemplate ?? ""}"`,
      };
    }
    return { ok: true, items: resolved };
  }

  const count = Math.max(0, Math.min(MAX_LOOP_ITERATIONS, loopData.count ?? 0));
  return {
    ok: true,
    items: Array.from({ length: count }, (_, i) => i),
  };
}

function collectIterationResult(
  terminalBodyNodes: WorkflowNode[],
  iterCompletedOutputs: Map<string, { variableName: string; value: unknown }>,
  fallbackItem: unknown,
): unknown {
  const executedOutputs = terminalBodyNodes
    .map((tn) => iterCompletedOutputs.get(tn.id))
    .filter((entry) => entry !== undefined);
  if (executedOutputs.length === 0) {
    return fallbackItem;
  }
  if (executedOutputs.length === 1) {
    return executedOutputs[0].value;
  }
  const combined: Record<string, unknown> = {};
  for (const entry of executedOutputs) {
    combined[entry.variableName] = entry.value;
  }
  return combined;
}

/** Parameters for executing a `loop` flow-control node. */
export interface ExecuteLoopNodeParams
  extends Omit<WorkflowExecutionContext, "allNodes">,
    WorkflowMutableState {
  step: WorkflowStepTools;
  node: WorkflowNode & { data: LoopNodeData };
  sortedNodes: WorkflowNode[];
  edges: WorkflowEdge[];
  loopBodyMap: Map<string, Set<string>>;
  nodeStates: Record<string, WorkflowNodeRunState>;
  activeArtifact: ArtifactData | null;
}

type LoopIterationOutcome =
  | {
      status: "completed";
      result: unknown;
      outputAttachmentIds: string[];
      activeWorkbookFilePath: string | null;
      activeArtifact: ArtifactData | null;
    }
  | { status: "cancelled" }
  | { status: "failed" };

async function executeLoopIteration(params: {
  loopParams: ExecuteLoopNodeParams;
  bodyNodes: WorkflowNode[];
  terminalBodyNodes: WorkflowNode[];
  item: unknown;
  index: number;
  total: number;
  outputAttachmentIds: string[];
  activeWorkbookFilePath: string | null;
  activeArtifact: ArtifactData | null;
}): Promise<LoopIterationOutcome> {
  const {
    loopParams,
    bodyNodes,
    terminalBodyNodes,
    item,
    index,
    total,
    outputAttachmentIds: initialOutputs,
    activeWorkbookFilePath: initialWorkbook,
    activeArtifact: initialArtifact,
  } = params;
  const {
    step,
    runId,
    userId,
    node,
    sortedNodes,
    edges,
    workflowRow,
    initialData,
    contextData,
    inputAttachmentIds,
    dryRun,
    nodeStates,
    emit,
  } = loopParams;

  let outputAttachmentIds = initialOutputs;
  let activeWorkbookFilePath = initialWorkbook;
  let activeArtifact = initialArtifact;

  const iterContextData: Record<string, unknown> = {
    ...contextData,
    [node.data.variableName]: {
      item,
      index,
      total,
      isFirst: index === 0,
      isLast: index === total - 1,
    },
    item,
    index,
  };
  const iterActiveHandles = new Map<string, Set<string>>([
    [node.id, new Set(["body"])],
  ]);
  const iterSkipped = new Set<string>();
  const iterCompletedOutputs = new Map<
    string,
    { variableName: string; value: unknown }
  >();

  for (let bIdx = 0; bIdx < bodyNodes.length; bIdx++) {
    const bodyNode = bodyNodes[bIdx];
    const bodyEligibility = resolveNodeExecutionEligibility(
      bodyNode.id,
      edges,
      iterActiveHandles,
      iterSkipped,
    );
    if (bodyEligibility === "skip") {
      iterSkipped.add(bodyNode.id);
      nodeStates[bodyNode.id] = { status: "skipped" };
      await step.run(
        `loop-${node.id}-iter-${index}-skip-${bodyNode.id}`,
        async () => {
          await updateActiveWorkflowRun(runId, { nodeStates });
          await emit({
            type: "workflow-node-skipped",
            runId,
            nodeId: bodyNode.id,
          });
        },
      );
      continue;
    }

    const bodyOutcome = await executeNodeWithGates({
      step,
      runId,
      userId,
      node: bodyNode,
      stepIndex: bIdx,
      allNodes: sortedNodes,
      workflowRow,
      initialData,
      contextData: iterContextData,
      inputAttachmentIds,
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      dryRun,
      nodeStates,
      emit,
      stepIdPrefix: `loop-${node.id}-iter-${index}-`,
    });

    if (bodyOutcome.status === "cancelled") {
      return { status: "cancelled" };
    }
    if (bodyOutcome.status !== "completed") {
      return { status: "failed" };
    }

    iterActiveHandles.set(bodyNode.id, new Set(bodyOutcome.activeHandles));
    iterContextData[bodyNode.data.variableName] = bodyOutcome.contextEntry;
    iterCompletedOutputs.set(bodyNode.id, {
      variableName: bodyNode.data.variableName,
      value: bodyOutcome.contextEntry,
    });
    outputAttachmentIds = bodyOutcome.outputAttachmentIds;
    activeWorkbookFilePath = bodyOutcome.activeWorkbookFilePath;
    activeArtifact = bodyOutcome.activeArtifact ?? activeArtifact;
  }

  return {
    status: "completed",
    result: collectIterationResult(
      terminalBodyNodes,
      iterCompletedOutputs,
      item,
    ),
    outputAttachmentIds,
    activeWorkbookFilePath,
    activeArtifact,
  };
}

/**
 * Executes a `loop` flow-control node by iterating over its body subgraph
 * with durable per-iteration Inngest step prefixes and terminal-node aggregation.
 */
export async function executeLoopNode(params: ExecuteLoopNodeParams): Promise<
  | {
      status: "completed";
      outputAttachmentIds: string[];
      activeWorkbookFilePath: string | null;
      activeArtifact: ArtifactData | null;
    }
  | { status: "cancelled" }
  | { status: "failed" }
> {
  const {
    step,
    runId,
    node,
    sortedNodes,
    edges,
    loopBodyMap,
    initialData,
    contextData,
    nodeStates,
    emit,
  } = params;

  let { outputAttachmentIds, activeWorkbookFilePath, activeArtifact } = params;
  const loopData = node.data;

  const itemsResult = resolveLoopItems(loopData, initialData, contextData);
  if (!itemsResult.ok) {
    await step.run(`fail-loop-${node.id}`, async () => {
      await failWorkflowRun(
        runId,
        node.id,
        `Loop node "${node.name}" ${itemsResult.errorMessage}`,
        emit,
        { nodeStates },
      );
    });
    return { status: "failed" };
  }

  const items = itemsResult.items;
  const defaultLimit =
    loopData.mode === "count"
      ? MAX_LOOP_ITERATIONS
      : DEFAULT_MAX_LOOP_ITERATIONS;
  const maxIter = Math.min(
    MAX_LOOP_ITERATIONS,
    Math.max(1, loopData.maxIterations ?? defaultLimit),
  );
  const truncated = items.length > maxIter;
  const slicedItems = items.slice(0, maxIter);

  const bodyNodeIds = loopBodyMap.get(node.id) ?? new Set<string>();
  const bodyNodes = sortedNodes.filter((n) => bodyNodeIds.has(n.id));
  const terminalBodyNodes = bodyNodes.filter(
    (bn) =>
      !edges.some(
        (e) => e.sourceNodeId === bn.id && bodyNodeIds.has(e.targetNodeId),
      ),
  );

  const results: unknown[] = [];
  for (let i = 0; i < slicedItems.length; i++) {
    const iterOutcome = await executeLoopIteration({
      loopParams: params,
      bodyNodes,
      terminalBodyNodes,
      item: slicedItems[i],
      index: i,
      total: slicedItems.length,
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
    });
    if (iterOutcome.status === "cancelled") {
      return { status: "cancelled" };
    }
    if (iterOutcome.status !== "completed") {
      return { status: "failed" };
    }
    results.push(iterOutcome.result);
    outputAttachmentIds = iterOutcome.outputAttachmentIds;
    activeWorkbookFilePath = iterOutcome.activeWorkbookFilePath;
    activeArtifact = iterOutcome.activeArtifact;
  }

  if (slicedItems.length === 0) {
    for (const bodyNode of bodyNodes) {
      nodeStates[bodyNode.id] = { status: "skipped" };
    }
  }

  contextData[loopData.variableName] = {
    results,
    items: slicedItems,
    count: slicedItems.length,
  };
  const loopNodeState = await step.run(
    `checkpoint-node-${node.id}`,
    async () => {
      const completedState: WorkflowNodeRunState = {
        status: "completed",
        loopSummary: {
          totalItems: items.length,
          iterations: slicedItems.length,
          truncated,
        },
        completedAt: new Date().toISOString(),
      };
      await updateActiveWorkflowRun(runId, {
        currentNodeId: node.id,
        nodeStates: { ...nodeStates, [node.id]: completedState },
        contextData,
        outputAttachmentIds,
      });
      if (slicedItems.length === 0) {
        for (const bodyNode of bodyNodes) {
          await emit({
            type: "workflow-node-skipped",
            runId,
            nodeId: bodyNode.id,
          });
        }
      }
      await emit({
        type: "workflow-node-complete",
        runId,
        nodeId: node.id,
        state: completedState,
        outputAttachmentIds,
      });
      return completedState;
    },
  );
  nodeStates[node.id] = loopNodeState;

  return {
    status: "completed",
    outputAttachmentIds,
    activeWorkbookFilePath,
    activeArtifact,
  };
}
