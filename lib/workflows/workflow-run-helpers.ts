import { eq } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { resolveLinkedSubagents } from "@/lib/agents/resolve-linked-subagents";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { executionAbortRegistry } from "@/lib/inngest/execution-abort-registry";
import { buildFileContext } from "@/lib/workflows/build-file-context";
import { WorkflowGraphError } from "@/lib/workflows/dag-planner";
import { evaluateIfConditionNode } from "@/lib/workflows/evaluate-if-condition";
import { executeAiStepNode } from "@/lib/workflows/execute-ai-step-node";
import { executeFilterNode } from "@/lib/workflows/execute-filter-node";
import { executeHttpRequestNode } from "@/lib/workflows/execute-http-node";
import { executeRenderUiNode } from "@/lib/workflows/execute-render-ui-node";
import { loadWorkflowContext } from "@/lib/workflows/load-workflow-context";
import { resolveEffectiveAiStepConfig } from "@/lib/workflows/resolve-effective-ai-step-config";
import { failWorkflowRun } from "@/lib/workflows/workflow-run-db";
import type { Agent } from "@/types/agent/agent";
import type { WorkflowRow } from "@/types/db/workflow-schema";
import type { AppError } from "@/types/error/app-error";
import type {
  ExecuteSingleNodeParams,
  NodeStepOutcome,
  WorkflowRunExecutionRow,
} from "@/types/lib/workflows/workflow-run-helpers";
import {
  type AiStepNodeData,
  RESERVED_STRUCTURED_OUTPUT_FIELDS,
  type WorkflowNode,
} from "@/types/workflows/workflow";

export { failWorkflowRun };

/** Normalizes a node execution error, preserving explicit validation and graph messages. */
function normalizeNodeExecutionError(err: unknown): {
  code: AppError["code"];
  message: string;
} {
  if (err instanceof NonRetriableError || err instanceof WorkflowGraphError) {
    return { code: ERROR_CODE.INVALID_INPUT, message: err.message };
  }
  const appErr = toAppError(err);
  return { code: appErr.code, message: appErr.message };
}

/** Resolves and instantiates the chat model configured for a workflow node. */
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
  const isSharedWorkflow = Boolean(
    workflowRow.userId && workflowRow.userId !== userId,
  );
  const resolveDefault = () =>
    (targetEffort
      ? resolveDefaultChatProvider(userId, targetEffort)
      : resolveDefaultChatProvider(userId)
    ).catch(() => null);
  const resolved = targetModelId
    ? await resolveProvider(userId, targetModelId, targetEffort).catch(() =>
        isSharedWorkflow ? resolveDefault() : null,
      )
    : await resolveDefault();
  return resolved?.sdkProvider?.chat && resolved.modelId
    ? resolved.sdkProvider.chat(resolved.modelId)
    : undefined;
}

/** Wraps execution of an AI step node with context loading and error normalization. */
async function executeAiStepNodeWrapper(
  params: ExecuteSingleNodeParams & {
    node: WorkflowNode & { data: AiStepNodeData };
    startedAt: string;
    abortSignal?: AbortSignal;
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
    activeArtifact,
    dryRun,
    kbContextByKey,
    emit,
    approvalResume,
    startedAt,
    abortSignal,
  } = params;

  const configOwnerId = workflowRow.userId ?? userId;
  let linkedAgent: Agent | null = null;
  if (node.data.agentId) {
    const [resolvedAgent] = await resolveLinkedSubagents(
      configOwnerId,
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
      ? await buildFileContext(stageIds, userId)
      : { attachmentRows: [], fileContext: "" };

  const wfCtx = await loadWorkflowContext({
    userId,
    ownerId: configOwnerId,
    runId,
    prefetchedKbContextByKey: kbContextByKey,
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
      configOwnerId,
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
      internalToolOverrides: wfCtx.internalToolOverrides,
      autoApprovedMcpToolsByServer: wfCtx.autoApprovedMcpToolsByServer,
      blockedMcpToolsByServer: wfCtx.blockedMcpToolsByServer,
      kbContext: wfCtx.kbContext,
      skillCatalog: wfCtx.availableSkills,
      preloadedSkills: wfCtx.selectedSkills,
      linkedSubagents: wfCtx.linkedSubagents,
      currentAttachmentRows: attachmentRows,
      currentOutputAttachmentIds: outputAttachmentIds,
      activeArtifact,
      dryRun,
      abortSignal,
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

  const abortHandle = executionAbortRegistry.register(
    `workflow:${runId}`,
    userId,
  );
  const abortSignal = abortHandle.controller.signal;

  try {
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
        abortSignal,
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
        abortSignal,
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
        abortSignal,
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
        configOwnerId: workflowRow.userId ?? userId,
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
      return await executeAiStepNodeWrapper({
        ...params,
        node: node as WorkflowNode & { data: AiStepNodeData },
        startedAt,
        abortSignal,
      });
    }

    await failWorkflowRun(
      runId,
      node.id,
      `Unsupported node kind "${node.data.kind}" in single-node executor.`,
      emit,
    );
    return { status: "failed" };
  } catch (err) {
    const { code, message } = normalizeNodeExecutionError(err);
    await failWorkflowRun(runId, node.id, message, emit, {
      code,
      nodeStates: params.nodeStates,
    });
    return { status: "failed" };
  } finally {
    abortHandle.release();
  }
}
