import type { ModelMessage } from "ai";
import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import {
  type WorkflowRow,
  workflowRun,
} from "@/drizzle/schemas/workflow-schema";
import { resolveLinkedSubagents } from "@/lib/agents/resolve-linked-subagents";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import type { WorkflowStreamEvent } from "@/lib/inngest/workflow-run-channel";
import { buildFileContext } from "@/lib/workflows/build-file-context";
import { evaluateIfConditionNode } from "@/lib/workflows/evaluate-if-condition";
import { executeAiStepNode } from "@/lib/workflows/execute-ai-step-node";
import { executeFilterNode } from "@/lib/workflows/execute-filter-node";
import { executeHttpRequestNode } from "@/lib/workflows/execute-http-node";
import { executeRenderUiNode } from "@/lib/workflows/execute-render-ui-node";
import { loadWorkflowContext } from "@/lib/workflows/load-workflow-context";
import { resolveEffectiveAiStepConfig } from "@/lib/workflows/resolve-effective-ai-step-config";
import { failWorkflowRun } from "@/lib/workflows/workflow-run-db";
import type { WorkflowApprovalResume } from "@/lib/workflows/workflow-tool-approval";
import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { PendingApproval } from "@/types/tool/approval";
import {
  type AiStepNodeData,
  RESERVED_STRUCTURED_OUTPUT_FIELDS,
  type WorkflowNode,
  type WorkflowNodeRunState,
} from "@/types/workflows/workflow";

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
>;

/** Outcome of executing a single node inside a durable Inngest `step.run`. */
export type NodeStepOutcome =
  | {
      status: "completed";
      activeHandles: string[];
      nodeState: WorkflowNodeRunState;
      contextEntry: unknown;
      outputAttachmentIds: string[];
      activeWorkbookFilePath: string | null;
      activeArtifact?: ArtifactData | null;
    }
  | {
      status: "awaiting_tool_approval";
      pendingApprovals: PendingApproval[];
      approvalMessages?: ModelMessage[];
    }
  | { status: "cancelled" }
  | { status: "failed" };

export { failWorkflowRun };

/** Static run-level context shared across workflow node executors and gate runners. */
export interface WorkflowExecutionContext {
  runId: string;
  userId: string;
  allNodes: WorkflowNode[];
  workflowRow: WorkflowRunExecutionRow;
  initialData: Record<string, unknown>;
  inputAttachmentIds: string[];
  dryRun: boolean;
  emit: (data: WorkflowStreamEvent) => Promise<void>;
}

/** Mutable execution state threaded between workflow nodes. */
export interface WorkflowMutableState {
  contextData: Record<string, unknown>;
  outputAttachmentIds: string[];
  activeWorkbookFilePath: string | null;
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

async function resolveNodeChatModel(params: {
  userId: string;
  nodeModelId?: string;
  nodeReasoningEffort?: WorkflowRow["reasoningEffort"];
  workflowRow: WorkflowRunExecutionRow;
  allNodes: WorkflowNode[];
}) {
  const { userId, nodeModelId, nodeReasoningEffort, workflowRow } = params;
  const targetModelId = nodeModelId || workflowRow.modelId;
  const targetEffort =
    nodeReasoningEffort ?? workflowRow.reasoningEffort ?? undefined;
  const resolved = targetModelId
    ? await resolveProvider(userId, targetModelId, targetEffort).catch(
        () => null,
      )
    : await (targetEffort
        ? resolveDefaultChatProvider(userId, targetEffort)
        : resolveDefaultChatProvider(userId)
      ).catch(() => null);
  return resolved?.sdkProvider?.chat && resolved.modelId
    ? resolved.sdkProvider.chat(resolved.modelId)
    : undefined;
}

async function executeAiStepNodeWrapper(
  params: ExecuteSingleNodeParams & {
    node: WorkflowNode & { data: AiStepNodeData };
    startedAt: string;
  },
): Promise<NodeStepOutcome> {
  const {
    runId,
    userId,
    node,
    stepIndex,
    allNodes,
    workflowRow,
    contextData,
    inputAttachmentIds,
    outputAttachmentIds,
    activeWorkbookFilePath,
    activeArtifact,
    dryRun,
    emit,
    approvalResume,
    startedAt,
  } = params;

  let linkedAgent: Agent | null = null;
  if (node.data.agentId) {
    const [resolvedAgent] = await resolveLinkedSubagents(
      userId,
      [node.data.agentId],
      { allowUnlinkable: true },
    );
    if (!resolvedAgent) {
      await failWorkflowRun(
        runId,
        node.id,
        `Linked agent "${node.data.agentId}" was not found or is no longer accessible.`,
        emit,
      );
      return { status: "failed" };
    }
    linkedAgent = resolvedAgent;
  }

  const effective = resolveEffectiveAiStepConfig({
    nodeData: node.data,
    linkedAgent,
    workflowRow,
  });

  const stageIds =
    outputAttachmentIds.length > 0
      ? [outputAttachmentIds[outputAttachmentIds.length - 1]]
      : inputAttachmentIds;
  const { attachmentRows, fileContext } =
    stageIds.length > 0
      ? await buildFileContext(stageIds, userId, {
          includePresignedUrls: !activeWorkbookFilePath,
        })
      : { attachmentRows: [], fileContext: "" };

  const wfCtx = await loadWorkflowContext({
    userId,
    workflowRow,
    nodes: allNodes,
    modelOverride: effective.modelId,
    nodeOverride: {
      agentId: node.data.agentId ?? undefined,
      reasoningEffort: effective.reasoningEffort,
      knowledgeBaseIds: effective.knowledgeBaseIds,
      skillMode: effective.skillMode,
      skillIds: effective.skillIds,
      subagentIds: effective.subagentIds,
      mcpServerIds: effective.mcpServerIds,
      toolIds: effective.toolIds,
    },
  });

  try {
    const aiRes = await executeAiStepNode({
      runId,
      nodeId: node.id,
      nodeName: node.name,
      stepIndex,
      userId,
      data: {
        ...node.data,
        mcpServerIds: effective.mcpServerIds,
        subagentIds: effective.subagentIds,
      },
      workflow: workflowRow,
      context: contextData,
      resolvedProvider: wfCtx.resolvedProvider!,
      allServers: wfCtx.allServers,
      runMcpTools: wfCtx.mcpTools,
      runToolSourceMap: wfCtx.toolSourceMap,
      runToolServerIdMap: wfCtx.toolServerIdMap,
      runToolRawNameMap: wfCtx.toolRawNameMap,
      kbContext: wfCtx.kbContext,
      skillCatalog: wfCtx.availableSkills,
      preloadedSkills: wfCtx.selectedSkills,
      linkedSubagents: wfCtx.linkedSubagents,
      currentAttachmentRows: attachmentRows,
      currentOutputAttachmentIds: outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      dryRun,
      emit,
      approvalResume,
      agentPersonaPrompt: effective.agentPersonaPrompt,
      effectiveTools: effective.toolIds,
      fileContext,
      availableUiTemplates: wfCtx.availableUiTemplates,
    });

    if (aiRes.status === "awaiting_tool_approval") {
      return {
        status: "awaiting_tool_approval",
        pendingApprovals: aiRes.pendingApprovals,
        approvalMessages: aiRes.approvalMessages,
      };
    }
    if (aiRes.status === "failed") return { status: "failed" };

    const structuredFields = aiRes.structuredOutput
      ? Object.fromEntries(
          Object.entries(aiRes.structuredOutput).filter(
            ([k]) => !RESERVED_STRUCTURED_OUTPUT_FIELDS.has(k),
          ),
        )
      : {};

    return {
      status: "completed",
      activeHandles: ["main"],
      contextEntry: {
        ...structuredFields,
        text: aiRes.summary,
        ...(aiRes.structuredOutput ? { data: aiRes.structuredOutput } : {}),
        artifact: aiRes.artifact,
        outputAttachmentId: aiRes.outputAttachmentId,
      },
      outputAttachmentIds: aiRes.currentOutputAttachmentIds,
      activeWorkbookFilePath: aiRes.activeWorkbookFilePath,
      activeArtifact:
        workflowRow.canvasConfig?.sharedCanvas !== false
          ? (aiRes.artifact ?? activeArtifact ?? null)
          : null,
      nodeState: {
        status: "completed",
        summary: aiRes.summary,
        ...(aiRes.structuredOutput
          ? { structuredOutput: aiRes.structuredOutput }
          : {}),
        artifact: aiRes.artifact,
        ...(aiRes.uiSnapshots ? { uiSnapshots: aiRes.uiSnapshots } : {}),
        outputAttachmentId: aiRes.outputAttachmentId,
        toolCalls: aiRes.toolCalls,
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  } finally {
    await wfCtx.mcpCleanup();
  }
}

/**
 * Executes a single DAG node (trigger, AI step, If condition, Filter, HTTP request, or Render UI).
 */
export async function executeSingleWorkflowNode(
  params: ExecuteSingleNodeParams,
): Promise<NodeStepOutcome> {
  const {
    runId,
    userId,
    node,
    allNodes,
    workflowRow,
    initialData,
    contextData,
    outputAttachmentIds,
    activeWorkbookFilePath,
    activeArtifact,
    dryRun,
    emit,
  } = params;

  const [currentRun] = await db
    .select({ id: workflowRun.id, status: workflowRun.status })
    .from(workflowRun)
    .where(eq(workflowRun.id, runId));

  if (!currentRun || currentRun.status === "failed") {
    return { status: "cancelled" };
  }

  const startedAt = new Date().toISOString();
  await emit({
    type: "workflow-node-start",
    runId,
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
  });

  if (
    node.data.kind === "manual_trigger" ||
    node.data.kind === "webhook_trigger" ||
    node.data.kind === "schedule_trigger"
  ) {
    const fallbackSeed =
      node.data.kind === "webhook_trigger"
        ? (initialData.webhook ?? initialData)
        : node.data.kind === "schedule_trigger"
          ? (initialData.schedule ?? initialData)
          : initialData;
    const seed = initialData[node.data.variableName] ?? fallbackSeed;
    return {
      status: "completed",
      activeHandles: ["main"],
      contextEntry: seed,
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      nodeState: {
        status: "completed",
        summary: `Triggered (${node.type})`,
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  }

  if (node.data.kind === "http_request") {
    const httpRes = await executeHttpRequestNode({
      runId,
      nodeId: node.id,
      stepIdPrefix: params.stepIdPrefix,
      data: node.data,
      context: contextData,
      dryRun,
    });
    const httpResponse = {
      status: httpRes.status,
      statusText: httpRes.statusText,
      data: httpRes.data,
    };
    return {
      status: "completed",
      activeHandles: ["main"],
      contextEntry: httpResponse,
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      nodeState: {
        status: "completed",
        summary: httpRes.summary,
        httpResponse,
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  }

  if (node.data.kind === "if_condition") {
    const model =
      node.data.evaluationMode !== "deterministic"
        ? await resolveNodeChatModel({
            userId,
            nodeModelId: node.data.modelId,
            nodeReasoningEffort: node.data.reasoningEffort,
            workflowRow,
            allNodes,
          })
        : undefined;
    const condRes = await evaluateIfConditionNode({
      data: node.data,
      context: contextData,
      model,
    });
    return {
      status: "completed",
      activeHandles: [condRes.branch],
      contextEntry: {
        branch: condRes.branch,
        result: condRes.branch === "true",
        reasoning: condRes.reasoning,
      },
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      nodeState: {
        status: "completed",
        summary: condRes.reasoning,
        branchTaken: condRes.branch,
        conditionReasoning: condRes.reasoning,
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  }

  if (node.data.kind === "filter") {
    const model =
      node.data.evaluationMode === "llm"
        ? await resolveNodeChatModel({
            userId,
            nodeModelId: node.data.modelId,
            nodeReasoningEffort: node.data.reasoningEffort,
            workflowRow,
            allNodes,
          })
        : undefined;
    const filterRes = await executeFilterNode({
      data: node.data,
      context: contextData,
      model,
    });
    return {
      status: "completed",
      activeHandles: filterRes.activeHandles,
      contextEntry: {
        items: filterRes.items,
        excluded: filterRes.excluded,
        count: filterRes.count,
        totalCount: filterRes.totalCount,
        reasoning: filterRes.reasoning,
      },
      outputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact,
      nodeState: {
        status: "completed",
        summary: filterRes.reasoning,
        filterSummary: {
          kept: filterRes.count,
          total: filterRes.totalCount,
          reasoning: filterRes.reasoning,
        },
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  }

  if (node.data.kind === "render_ui") {
    const renderRes = await executeRenderUiNode({
      runId,
      nodeId: node.id,
      nodeName: node.name,
      stepIndex: params.stepIndex,
      userId,
      data: node.data,
      context: contextData,
      currentOutputAttachmentIds: outputAttachmentIds,
    });
    if (renderRes.status === "failed") {
      await failWorkflowRun(runId, node.id, renderRes.errorMessage, emit);
      return { status: "failed" };
    }
    return {
      status: "completed",
      activeHandles: ["main"],
      contextEntry: {
        artifact: renderRes.artifact,
        outputAttachmentId: renderRes.outputAttachmentId,
        state: renderRes.state,
      },
      outputAttachmentIds: renderRes.currentOutputAttachmentIds,
      activeWorkbookFilePath,
      activeArtifact:
        workflowRow.canvasConfig?.sharedCanvas !== false
          ? renderRes.artifact
          : null,
      nodeState: {
        status: "completed",
        summary: renderRes.summary,
        artifact: renderRes.artifact,
        outputAttachmentId: renderRes.outputAttachmentId,
        startedAt,
        completedAt: new Date().toISOString(),
      },
    };
  }

  if (node.data.kind === "ai_step") {
    return executeAiStepNodeWrapper({
      ...params,
      node: node as WorkflowNode & { data: AiStepNodeData },
      startedAt,
    });
  }

  await failWorkflowRun(
    runId,
    node.id,
    `Unsupported node kind "${node.data.kind}" in single-node executor.`,
    emit,
  );
  return { status: "failed" };
}
