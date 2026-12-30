import { streamText } from "ai";
import { and, eq } from "drizzle-orm";
import { env } from "@/config/env";
import {
  buildToolApproval,
  isInternalToolBlocked,
} from "@/config/tool-approval";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { db } from "@/drizzle/db";
import { message } from "@/drizzle/schemas/chat-schema";
import { assembleModelMessages } from "@/lib/chat/assemble-model-messages";
import { buildApprovalResumeMessages } from "@/lib/chat/build-approval-resume";
import { buildSystemPrompt } from "@/lib/chat/build-system-prompt";
import { estimateToolDefinitionsTokens } from "@/lib/chat/calculate-context-tokens";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { chatApprovalRegistry } from "@/lib/chat/chat-approval-registry";
import { reconcileStagedAttachments } from "@/lib/chat/cleanup-staged-attachments";
import { compactChatThread } from "@/lib/chat/compact-chat-thread";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { extractThreadCanvasArtifacts } from "@/lib/chat/extract-canvas-artifacts";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import {
  persistAssistantResponse,
  updateAssistantResponse,
} from "@/lib/chat/persist-response";
import {
  estimateModelMessageTokens,
  prepareChatMessages,
} from "@/lib/chat/prepare-chat-messages";
import { loadEnabledUiTemplateSummaries } from "@/lib/chat/resolve-ui-template";
import { resolveUserToolPolicies } from "@/lib/chat/resolve-user-tool-policies";
import { sliceThreadFromLatestCompaction } from "@/lib/chat/slice-thread-from-compaction";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { wrapToolMapWithFilePersistence } from "@/lib/chat/wrap-mcp-tool-file-persistence";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { chatChannel } from "@/lib/inngest/chat-channel";
import { buildCompletedToolsMessages } from "@/lib/inngest/chat-response/build-completed-tools-messages";
import { buildStreamExecutionConfig } from "@/lib/inngest/chat-response/chat-execution-config/build-stream-execution-config";
import { extractFileAttachments } from "@/lib/inngest/chat-response/chat-execution-config/extract-file-attachments";
import { handleChatGenerationError } from "@/lib/inngest/chat-response/chat-execution-config/handle-chat-generation-error";
import { isAbortError } from "@/lib/inngest/chat-response/chat-execution-config/is-abort-error";
import { loadChatExecutionResources } from "@/lib/inngest/chat-response/chat-execution-config/load-chat-execution-resources";
import { resolveOrchestratorMaxSteps } from "@/lib/inngest/chat-response/chat-execution-config/resolve-orchestrator-max-steps";
import { validateModelCapabilities } from "@/lib/inngest/chat-response/chat-execution-config/validate-model-capabilities";
import { persistAbortedAssistantResponse } from "@/lib/inngest/chat-response/complete-assistant-response/persist-aborted-assistant-response";
import { createStreamEmitter } from "@/lib/inngest/chat-response/create-stream-emitter";
import { setupChatMcpTools } from "@/lib/inngest/chat-response/setup-chat-mcp-tools";
import { executeModelStreamPipeline } from "@/lib/inngest/chat-response/stream-pipeline";
import { buildOrchestratorToolSet } from "@/lib/inngest/chat-response/tool-set-builder";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";
import { wrapSubagentToolsWithApproval } from "@/lib/subagents/wrap-subagent-tools-with-approval";
import { buildWorkflowBuilderSystemPrompt } from "@/lib/workflows/build-workflow-builder-prompt";
import type { UserToolPolicies } from "@/types/lib/chat/resolve-user-tool-policies";
import type { ExecutionAccumulator } from "@/types/lib/inngest/chat-response/stream-pipeline";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode, PendingApproval } from "@/types/tool/approval";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Handles errors during chat generation, persisting partial responses on abort
 * and cleaning up scratchpad files on unrecoverable failures.
 *
 * @author Maruf Bepary
 */
async function handleChatExecutionError(
  error: unknown,
  signal: AbortSignal,
  chatId: string,
  assistantMessageId: string,
  persistAbortedResponse: () => Promise<boolean>,
  emit: ReturnType<typeof createStreamEmitter>,
  assistantRowPersisted: boolean,
  userId?: string,
  stagedAttachmentIds: string[] = [],
  stagedAttachmentKeys: string[] = [],
  userMessageId?: string,
): Promise<void> {
  if (isAbortError(error, signal)) {
    await persistAbortedResponse();
  } else if (!assistantRowPersisted) {
    await reconcileStagedAttachments({
      userId,
      chatId,
      userMessageId,
      assistantMessageId,
      stagedAttachmentIds,
      stagedAttachmentKeys,
    });
    await deleteScratchpadFiles(assistantMessageId);
  }
  await handleChatGenerationError(error, signal, chatId, emit);
}

/** Reads the parked tool approval payload for an assistant message, if any. */
async function readParkedApproval(assistantMessageId: string, chatId: string) {
  const [row] = await db
    .select({
      content: message.content,
      metadata: message.metadata,
      parentId: message.parentId,
    })
    .from(message)
    .where(
      and(
        eq(message.id, assistantMessageId),
        eq(message.chatId, chatId),
        eq(message.role, "assistant"),
      ),
    )
    .limit(1);

  if (!row) return null;
  return {
    content: row.content ?? "",
    parentId: row.parentId,
    meta: parseMessageMetadata(row.metadata),
  };
}

/** Reads the user's tool/model selection metadata for a message. */
async function readUserSelection(userMessageId: string, chatId: string) {
  const [row] = await db
    .select({ metadata: message.metadata })
    .from(message)
    .where(and(eq(message.id, userMessageId), eq(message.chatId, chatId)))
    .limit(1);

  return parseMessageMetadata(row?.metadata);
}

/** Overrides restored when resuming a chat response after tool approval. */
interface ApprovalResumeOverrides {
  userMessageId: string;
  model?: string;
  reasoningEffort?: ReasoningEffort;
  selectedServerIds?: string[];
  selectedTools?: string[];
  selectedAgentId?: string;
  selectedSkillIds?: string[];
  selectedKbIds?: string[];
  subagentsEnabled?: boolean;
  subagentModelId?: string;
  subagentIds?: string[];
  approvalMode?: ApprovalMode;
  approvalRound: number;
  parkedApprovals: PendingApproval[];
}

/** Hydrates parked approval state and tool resolution overrides when resuming an interrupted run. */
async function hydrateApprovalResumeState(params: {
  assistantMessageId: string;
  chatId: string;
  eventUserMessageId?: string;
  accumulator: ExecutionAccumulator;
}): Promise<ApprovalResumeOverrides | null> {
  const { assistantMessageId, chatId, eventUserMessageId, accumulator } =
    params;
  const parked = await readParkedApproval(assistantMessageId, chatId);
  if (!parked || parked.meta.pendingApprovals.length === 0) {
    return null;
  }
  const userMessageId =
    eventUserMessageId ??
    parked.meta.parentUserMessageId ??
    parked.parentId ??
    "";
  if (!userMessageId) {
    return null;
  }

  const userMeta = await readUserSelection(userMessageId, chatId);
  accumulator.accumulatedText = parked.content;
  accumulator.accumulatedReasoning = parked.meta.reasoning ?? "";
  accumulator.completedTools = (parked.meta.toolData?.toolCalls ?? []).map(
    (tc) => ({
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      args: tc.args,
      serverName: tc.serverName,
      result: parked.meta.toolData?.toolResults.find(
        (tr) => tr.toolCallId === tc.toolCallId,
      )?.result,
    }),
  );

  const parkedApprovals = parked.meta.pendingApprovals;
  for (const pa of parkedApprovals) {
    if (
      !accumulator.completedTools.some((tc) => tc.toolCallId === pa.toolCallId)
    ) {
      accumulator.completedTools.push({
        toolCallId: pa.toolCallId,
        toolName: pa.toolName,
        args: pa.args,
        serverName: pa.serverName,
      });
    }
  }

  return {
    userMessageId,
    model: userMeta.modelId ?? parked.meta.modelId ?? undefined,
    reasoningEffort: userMeta.reasoningEffort,
    selectedServerIds: userMeta.selectedServerIds ?? undefined,
    selectedTools: userMeta.selectedTools ?? undefined,
    selectedAgentId: userMeta.assistantId,
    selectedSkillIds: userMeta.selectedSkillIds ?? undefined,
    selectedKbIds: userMeta.selectedKbIds ?? undefined,
    subagentsEnabled: userMeta.subagentsEnabled,
    subagentModelId: userMeta.subagentModelId,
    subagentIds: userMeta.subagentIds,
    approvalMode: userMeta.approvalMode ?? parked.meta.approvalMode,
    approvalRound: parked.meta.approvalRound,
    parkedApprovals,
  };
}

/** Collects tool names that were explicitly pre-approved by the user for this turn. */
function collectPreUnlockedToolNames(
  parkedApprovals: readonly PendingApproval[],
  completedTools: ExecutionAccumulator["completedTools"],
): Set<string> {
  const searchedToolNames = completedTools.flatMap((t) => {
    if (t.toolName !== "search_app_tools") return [];
    const res = t.result as { tools?: Array<{ name?: unknown }> } | undefined;
    if (!res || !Array.isArray(res.tools)) return [];
    return res.tools
      .map((item) => item?.name)
      .filter((name): name is string => typeof name === "string");
  });

  return new Set([
    ...parkedApprovals.map((a) => a.toolName),
    ...completedTools.map((t) => t.toolName),
    ...searchedToolNames,
  ]);
}

/** Wraps subagent tools with the active approval policy and tracking hooks. */
function createSubagentToolWrapper(params: {
  userId: string;
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  resolvedModelId: string;
  resolvedApprovalMode: ApprovalMode;
  internalToolOverrides: UserToolPolicies["internalToolOverrides"];
  autoApprovedMcpToolsByServer: Record<string, string[]>;
  blockedMcpToolsByServer: Record<string, string[]>;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  toolRawNameMap: Record<string, string>;
  accumulator: ExecutionAccumulator;
  assistantRowState: { persisted: boolean };
  abortSignal: AbortSignal;
  emit: ReturnType<typeof createStreamEmitter>;
  getNextRound: () => number;
}) {
  return (
    workerTools: Parameters<
      typeof wrapSubagentToolsWithApproval
    >[0]["workerTools"],
    targetAgent: { id: string; name: string },
  ) => {
    const subagentApprovalMap = buildToolApproval(
      Object.keys(workerTools),
      params.resolvedApprovalMode,
      {
        internalToolOverrides: params.internalToolOverrides,
        autoApprovedMcpToolsByServer: params.autoApprovedMcpToolsByServer,
        blockedMcpToolsByServer: params.blockedMcpToolsByServer,
        toolServerIdMap: params.toolServerIdMap,
        toolRawNameMap: params.toolRawNameMap,
      },
    );
    return wrapSubagentToolsWithApproval({
      workerTools,
      toolApprovalMap: subagentApprovalMap,
      subagentId: targetAgent.id,
      subagentName: targetAgent.name,
      toolSourceMap: params.toolSourceMap,
      toolServerIdMap: params.toolServerIdMap,
      assistantMessageId: params.assistantMessageId,
      abortSignal: params.abortSignal,
      emit: params.emit,
      persistPendingApprovals: async (approvals, round) => {
        const metadata = buildAssistantFinishMetadata({
          model: params.resolvedModelId,
          reasoning: params.accumulator.accumulatedReasoning,
          completedTools: params.accumulator.completedTools,
          pendingApprovals: approvals,
          approvalRound: round,
          parentUserMessageId: params.userMessageId,
        });
        const updated = await updateAssistantResponse({
          messageId: params.assistantMessageId,
          chatId: params.chatId,
          content: params.accumulator.accumulatedText,
          metadata,
          userId: params.userId,
          attachmentIds: params.accumulator.stagedAttachmentIds,
        });
        if (updated) {
          params.assistantRowState.persisted = true;
          return;
        }
        const created = await persistAssistantResponse({
          chatId: params.chatId,
          assistantMessageId: params.assistantMessageId,
          content: params.accumulator.accumulatedText,
          parentId: params.userMessageId,
          metadata,
          userId: params.userId,
          attachmentIds: params.accumulator.stagedAttachmentIds,
        });
        if (!created) {
          throw new Error("Failed to persist pending approvals");
        }
        params.assistantRowState.persisted = true;
      },
      onApprovalTimeout: async (approvals) => {
        const timedOutIds = new Set(approvals.map((a) => a.approvalId));
        await db.transaction(async (tx) => {
          const [row] = await tx
            .select({ metadata: message.metadata })
            .from(message)
            .where(
              and(
                eq(message.id, params.assistantMessageId),
                eq(message.chatId, params.chatId),
              ),
            )
            .limit(1)
            .for("update");
          if (!row?.metadata) return;
          const parsed = JSON.parse(row.metadata) as Record<string, unknown>;
          const existing = Array.isArray(parsed.pendingApprovals)
            ? (parsed.pendingApprovals as Array<{ approvalId?: string }>)
            : [];
          const remaining = existing.filter(
            (a) => !a.approvalId || !timedOutIds.has(a.approvalId),
          );
          if (remaining.length === existing.length) return;
          await tx
            .update(message)
            .set({
              metadata: JSON.stringify({
                ...parsed,
                pendingApprovals: remaining,
              }),
              updatedAt: new Date(),
            })
            .where(eq(message.id, params.assistantMessageId));
        });
      },
      getNextRound: params.getNextRound,
      maxRounds: env.CHAT_MAX_APPROVAL_ROUNDS,
      refreshApprovalMap: async () => {
        const latestServers = await loadUserEnabledMcpServers(params.userId);
        const latestPolicies = await resolveUserToolPolicies({
          userId: params.userId,
          servers: latestServers,
        });
        return buildToolApproval(
          Object.keys(workerTools),
          params.resolvedApprovalMode,
          {
            internalToolOverrides: latestPolicies.internalToolOverrides,
            autoApprovedMcpToolsByServer:
              latestPolicies.autoApprovedMcpToolsByServer,
            blockedMcpToolsByServer: latestPolicies.blockedMcpToolsByServer,
            toolServerIdMap: params.toolServerIdMap,
            toolRawNameMap: params.toolRawNameMap,
          },
        );
      },
    });
  };
}

/** Compacts older thread history when token usage exceeds the configured budget threshold. */
async function maybeCompactThreadHistory(params: {
  chatId: string;
  userMessageId: string;
  thread: Awaited<ReturnType<typeof loadChatExecutionResources>>["thread"];
  activeMessages: Awaited<
    ReturnType<typeof loadChatExecutionResources>
  >["thread"];
  resolved: Awaited<ReturnType<typeof loadChatExecutionResources>>["resolved"];
  maxContextTokens: number | undefined;
  systemPrompt: string;
  toolDefinitionsTokens: number;
  abortSignal: AbortSignal;
  emit: ReturnType<typeof createStreamEmitter>;
  buildEffectiveSystemPrompt: (summary: string | undefined) => Promise<string>;
}): Promise<{
  systemPrompt: string;
  effectiveHistory: Awaited<
    ReturnType<typeof loadChatExecutionResources>
  >["thread"];
  preAssembledMessages?: ReturnType<typeof assembleModelMessages>;
}> {
  const {
    chatId,
    userMessageId,
    thread,
    activeMessages,
    resolved,
    maxContextTokens,
    systemPrompt,
    toolDefinitionsTokens,
    abortSignal,
    emit,
    buildEffectiveSystemPrompt,
  } = params;

  if (maxContextTokens === undefined || activeMessages.length <= 2) {
    return { systemPrompt, effectiveHistory: activeMessages };
  }

  const assembled = assembleModelMessages(activeMessages);
  const estimatedHistoryTokens = assembled.reduce(
    (sum, m) => sum + estimateModelMessageTokens(m),
    0,
  );
  const nonHistoryOverheadTokens =
    estimateTokens(systemPrompt) + toolDefinitionsTokens;

  if (estimatedHistoryTokens + nonHistoryOverheadTokens <= maxContextTokens) {
    return {
      systemPrompt,
      effectiveHistory: activeMessages,
      preAssembledMessages: assembled,
    };
  }

  await emit({ type: "compacting" });
  const compacted = await compactChatThread({
    chatId,
    thread,
    resolved,
    auto: true,
    reparentUserMessageId: userMessageId,
    abortSignal,
  });
  if (!compacted.ok) {
    const code = compacted.error.code;
    switch (code) {
      case ERROR_CODE.INVALID_INPUT:
      case ERROR_CODE.UPSTREAM_HTTP:
        log.warn(
          "Auto-compaction unavailable; falling back to truncation ({code})",
          { code },
        );
        return {
          systemPrompt,
          effectiveHistory: activeMessages,
          preAssembledMessages: assembled,
        };
      case ERROR_CODE.CONFLICT:
      case ERROR_CODE.INTERNAL:
        throw new AppException(compacted.error);
      default:
        code satisfies never;
        throw new Error("Unhandled compaction failure");
    }
  }
  const nextSystemPrompt = await buildEffectiveSystemPrompt(
    compacted.value.summary,
  );
  await emit({ type: "compacted" });
  return {
    systemPrompt: nextSystemPrompt,
    effectiveHistory: [thread[thread.length - 1]],
  };
}

/** Assembles the final system prompt and model message array for a chat turn. */
async function prepareChatPromptAndMessages(params: {
  chatId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userMessageId: string;
  workflowBuilderId: string | null;
  isWorkflowBuilderChat: boolean;
  isToolCallingModel: boolean;
  isInteractiveUiEnabled: boolean;
  isApprovalResume: boolean;
  decisions: Array<{ approvalId: string; approved: boolean }> | undefined;
  parkedApprovals: PendingApproval[];
  accumulator: ExecutionAccumulator;
  resources: Awaited<ReturnType<typeof loadChatExecutionResources>>;
  activeMessages: Awaited<
    ReturnType<typeof loadChatExecutionResources>
  >["thread"];
  compactionSummary: string | undefined;
  fileAttachments: ReturnType<typeof extractFileAttachments>;
  allTools: ReturnType<typeof buildOrchestratorToolSet>["allTools"];
  hasKbTool: boolean;
  isSubagentDelegationEnabled: boolean;
  availableUiTemplates: Awaited<
    ReturnType<typeof loadEnabledUiTemplateSummaries>
  >;
  abortSignal: AbortSignal;
  emit: ReturnType<typeof createStreamEmitter>;
}) {
  const {
    chatId,
    userId,
    userName,
    userEmail,
    userMessageId,
    workflowBuilderId,
    isWorkflowBuilderChat,
    isToolCallingModel,
    isInteractiveUiEnabled,
    isApprovalResume,
    decisions,
    parkedApprovals,
    accumulator,
    resources: { userSettings, resolved, ctx, thread },
    activeMessages,
    compactionSummary,
    fileAttachments,
    allTools,
    hasKbTool,
    isSubagentDelegationEnabled,
    availableUiTemplates,
    abortSignal,
    emit,
  } = params;

  const canvasArtifacts = isWorkflowBuilderChat
    ? []
    : extractThreadCanvasArtifacts(thread);
  const hasDeniedDecision =
    isApprovalResume &&
    Array.isArray(decisions) &&
    decisions.some((d) => !d.approved);

  const buildEffectiveSystemPrompt = async (
    summary: string | undefined,
  ): Promise<string> => {
    const base = isWorkflowBuilderChat
      ? await buildWorkflowBuilderSystemPrompt(userId, workflowBuilderId!, {
          compactionSummary: summary,
        })
      : buildSystemPrompt(
          userSettings?.globalSystemPrompt,
          ctx.projectRow?.globalPrompt,
          ctx.agentRow?.prompt,
          isToolCallingModel && hasKbTool,
          {
            attachmentNames: fileAttachments.map((a) => a.name),
            availableSkills: ctx.availableSkills,
            selectedSkills: ctx.selectedSkills,
            supportsTools: isToolCallingModel,
            userContext: { name: userName, email: userEmail },
            userMemories: ctx.userMemories,
            projectMemories: ctx.projectMemories,
            isInProject: Boolean(ctx.chatRow?.projectId),
            canSaveMemory: Boolean(allTools && "save_memory" in allTools),
            isSubagentDelegationEnabled,
            availableSubagents: ctx.linkedSubagents,
            canvasArtifacts,
            compactionSummary: summary,
            isInteractiveUiEnabled,
            availableUiTemplates,
          },
        );
    return hasDeniedDecision
      ? `${base}\n\n---\n\n## Tool Approval Policy\nIf the user denied a tool call, do NOT retry that exact tool call. Acknowledge the denial and proceed with alternative approaches or ask the user how they would like to proceed.`
      : base;
  };

  const initialSystemPrompt =
    await buildEffectiveSystemPrompt(compactionSummary);
  const toolDefinitionsTokens = estimateToolDefinitionsTokens(
    allTools ? Object.keys(allTools) : [],
    isToolCallingModel ? (ctx.servers?.length ?? 0) : 0,
  );
  const maxContextTokens = resolved.modelRow?.contextWindow
    ? Math.floor(resolved.modelRow.contextWindow * 0.85)
    : undefined;

  const { systemPrompt, effectiveHistory, preAssembledMessages } =
    await maybeCompactThreadHistory({
      chatId,
      userMessageId,
      thread,
      activeMessages,
      resolved,
      maxContextTokens,
      systemPrompt: initialSystemPrompt,
      toolDefinitionsTokens,
      abortSignal,
      emit,
      buildEffectiveSystemPrompt,
    });

  const finalNonHistoryOverheadTokens =
    estimateTokens(systemPrompt) + toolDefinitionsTokens;
  const historyTokenBudget =
    maxContextTokens !== undefined
      ? Math.max(1, maxContextTokens - finalNonHistoryOverheadTokens)
      : undefined;

  const preparedMessages = prepareChatMessages({
    history: effectiveHistory,
    maxContextTokens: historyTokenBudget,
    preAssembledMessages,
  });
  const priorCompletedTools = isApprovalResume
    ? accumulator.completedTools.filter(
        (tc) =>
          tc.result !== undefined &&
          !parkedApprovals.some((pa) => pa.toolCallId === tc.toolCallId),
      )
    : [];
  const priorStepMessages = buildCompletedToolsMessages(priorCompletedTools);
  const finalMessages =
    isApprovalResume && parkedApprovals.length > 0 && decisions
      ? [
          ...preparedMessages,
          ...priorStepMessages,
          ...buildApprovalResumeMessages(parkedApprovals, decisions),
        ]
      : preparedMessages;

  return { systemPrompt, finalMessages };
}

/**
 * Inngest durable function generating AI chat responses in the background.
 * Streams tokens, reasoning, and tool calls to Inngest Realtime channel,
 * survives client disconnections and page refreshes, and persists the
 * assistant message to the database upon completion.
 *
 * @author Maruf Bepary
 */
export const generateChatResponse = inngest.createFunction(
  {
    id: "generate-chat-response",
    retries: 0,
    concurrency: {
      key: "event.data.chatId",
      limit: 1,
    },
    triggers: [
      { event: "chat/response.generate" },
      { event: "chat/approval.respond" },
    ],
    cancelOn: [
      {
        event: "chat/response.cancel",
        if: "async.data.chatId == event.data.chatId && async.data.userId == event.data.userId",
      },
    ],
  },
  async ({ event, runId }) => {
    const isApprovalResume = event.name === "chat/approval.respond";
    const { chatId, userId, userName, userEmail } = event.data;
    const chatOwnerId: string = event.data.chatOwnerId ?? userId;

    let userMessageId: string = event.data.userMessageId ?? "";
    let model: string | undefined = event.data.model;
    let reasoningEffort: ReasoningEffort | undefined =
      event.data.reasoningEffort;
    let selectedServerIds: string[] | undefined = event.data.selectedServerIds;
    let selectedTools: string[] | undefined = event.data.selectedTools;
    let selectedAgentId: string | undefined = event.data.selectedAgentId;
    let selectedSkillIds: string[] | undefined = event.data.selectedSkillIds;
    let selectedKbIds: string[] | undefined = event.data.selectedKbIds;
    let subagentsEnabled: boolean | undefined = event.data.subagentsEnabled;
    let subagentModelId: string | undefined = event.data.subagentModelId;
    let subagentIds: string[] | undefined = event.data.subagentIds;
    let approvalMode: ApprovalMode | undefined = event.data.approvalMode;
    const assistantMessageId: string = isApprovalResume
      ? event.data.assistantMessageId
      : crypto.randomUUID();
    let approvalRound = 0;
    let parkedApprovals: PendingApproval[] = [];

    const { controller: abortController, release: releaseAbortController } =
      chatAbortRegistry.register(chatId, userId);

    const ch = chatChannel({ chatId });
    const emit = createStreamEmitter(abortController.signal, ch.stream);

    let mcpCleanup: () => Promise<void> = async () => {};
    let resolvedModelId = model ?? "";
    const accumulator: ExecutionAccumulator = {
      accumulatedText: "",
      accumulatedReasoning: "",
      completedTools: [],
      stagedAttachmentIds: [],
      stagedAttachmentKeys: [],
    };

    const assistantRowState = { persisted: isApprovalResume };

    const persistAbortedResponse = () =>
      persistAbortedAssistantResponse({
        chatId,
        assistantMessageId,
        userMessageId,
        resolvedModelId,
        accumulatedText: accumulator.accumulatedText,
        accumulatedReasoning: accumulator.accumulatedReasoning,
        completedTools: accumulator.completedTools,
        isUpdate: assistantRowState.persisted,
        userId,
        stoppedRunId: runId,
        stagedAttachmentIds: accumulator.stagedAttachmentIds,
        stagedAttachmentKeys: accumulator.stagedAttachmentKeys,
      });

    try {
      if (isApprovalResume) {
        const resumeState = await hydrateApprovalResumeState({
          assistantMessageId,
          chatId,
          eventUserMessageId: event.data.userMessageId,
          accumulator,
        });
        if (!resumeState) return;
        userMessageId = resumeState.userMessageId;
        model = resumeState.model;
        resolvedModelId = model ?? "";
        reasoningEffort = resumeState.reasoningEffort;
        selectedServerIds = resumeState.selectedServerIds;
        selectedTools = resumeState.selectedTools;
        selectedAgentId = resumeState.selectedAgentId;
        selectedSkillIds = resumeState.selectedSkillIds;
        selectedKbIds = resumeState.selectedKbIds;
        subagentsEnabled = resumeState.subagentsEnabled;
        subagentModelId = resumeState.subagentModelId;
        subagentIds = resumeState.subagentIds;
        approvalMode = resumeState.approvalMode;
        approvalRound = resumeState.approvalRound;
        parkedApprovals = resumeState.parkedApprovals;
      }

      await emit({ type: "start", messageId: assistantMessageId });

      const resources = await loadChatExecutionResources({
        userId,
        chatOwnerId,
        chatId,
        userMessageId,
        model,
        subagentModelId,
        selectedServerIds,
        selectedKbIds,
        selectedAgentId,
        selectedSkillIds,
        selectedSubagentIds: subagentIds,
      });
      const { userSettings, resolved, workerResolved, ctx, thread } = resources;

      resolvedModelId = resolved.modelId;
      const isToolCallingModel = !!resolved.modelRow.capTools;
      const workflowBuilderId = ctx.chatRow?.workflowId ?? null;
      const isWorkflowBuilderChat = Boolean(workflowBuilderId);

      const mcpState = isWorkflowBuilderChat
        ? {
            mcpTools: {},
            subagentMcpTools: {},
            toolSourceMap: {},
            toolServerIdMap: {},
            toolRawNameMap: {},
            mcpCleanup: async () => {},
            hasExternalMcpTools: false,
          }
        : await setupChatMcpTools(
            isToolCallingModel,
            ctx.servers,
            selectedTools,
            ctx.subagentServers,
            ctx.linkedSubagents,
          );
      mcpCleanup = mcpState.mcpCleanup;

      const sliced = sliceThreadFromLatestCompaction(thread);
      const activeMessages = sliced.activeMessages;

      validateModelCapabilities({
        isToolCallingModel,
        hasExternalMcpTools: mcpState.hasExternalMcpTools,
        selectedTools,
        thread: activeMessages,
        capVision: resolved.modelRow.capVision,
      });

      if (isWorkflowBuilderChat && !isToolCallingModel) {
        throw new ToolsNotSupportedError();
      }

      const fileAttachments = extractFileAttachments(thread);
      const {
        internalToolOverrides,
        autoApprovedMcpToolsByServer,
        blockedMcpToolsByServer,
      } = await resolveUserToolPolicies({
        userId,
        userSettings,
        servers: ctx.servers,
        subagentServers: ctx.subagentServers,
      });
      const resolvedApprovalMode: ApprovalMode =
        approvalMode ?? (userSettings?.defaultAutoApprove ? "auto" : "ask");

      const preUnlockedToolNames = isApprovalResume
        ? collectPreUnlockedToolNames(
            parkedApprovals,
            accumulator.completedTools,
          )
        : undefined;

      const wrapSubagentTools = createSubagentToolWrapper({
        userId,
        chatId,
        assistantMessageId,
        userMessageId,
        resolvedModelId,
        resolvedApprovalMode,
        internalToolOverrides,
        autoApprovedMcpToolsByServer,
        blockedMcpToolsByServer,
        toolSourceMap: mcpState.toolSourceMap,
        toolServerIdMap: mcpState.toolServerIdMap,
        toolRawNameMap: mcpState.toolRawNameMap,
        accumulator,
        assistantRowState,
        abortSignal: abortController.signal,
        emit,
        getNextRound: () => ++approvalRound,
      });

      const isInteractiveUiEnabled =
        !isWorkflowBuilderChat &&
        !isInternalToolBlocked("interactive_ui", internalToolOverrides) &&
        (selectedTools === undefined ||
          selectedTools.includes(INTERNAL_TOOL_IDS.INTERACTIVE_UI));

      const availableUiTemplates = isInteractiveUiEnabled
        ? await loadEnabledUiTemplateSummaries(userId)
        : [];

      const filePersistenceCtx = {
        userId,
        stagedAttachmentIds: accumulator.stagedAttachmentIds,
        stagedAttachmentKeys: accumulator.stagedAttachmentKeys,
      };
      const persistedMcpTools = wrapToolMapWithFilePersistence(
        mcpState.mcpTools,
        filePersistenceCtx,
      );
      const persistedSubagentMcpTools = wrapToolMapWithFilePersistence(
        mcpState.subagentMcpTools,
        filePersistenceCtx,
      );

      const {
        allTools,
        hasAnyTools,
        hasKbTool,
        hasArtifactTool,
        artifactTools,
        isSubagentDelegationEnabled,
      } = buildOrchestratorToolSet({
        userId,
        chatId,
        assistantMessageId,
        isToolCallingModel,
        mcpTools: persistedMcpTools,
        subagentMcpTools: persistedSubagentMcpTools,
        toolSourceMap: mcpState.toolSourceMap,
        toolServerIdMap: mcpState.toolServerIdMap,
        selectedTools,
        ctx: { ...ctx, availableUiTemplates },
        fileAttachments,
        isMemoryEnabled: userSettings?.memoryEnabled ?? true,
        subagentsEnabled,
        resolved,
        resolvedModelId,
        workerResolved,
        internalToolOverrides,
        preUnlockedToolNames,
        isInteractiveUiEnabled,
        wrapSubagentTools,
      });

      const toolApproval = allTools
        ? buildToolApproval(Object.keys(allTools), resolvedApprovalMode, {
            internalToolOverrides,
            autoApprovedMcpToolsByServer,
            blockedMcpToolsByServer,
            toolServerIdMap: mcpState.toolServerIdMap,
            toolRawNameMap: mcpState.toolRawNameMap,
          })
        : undefined;

      const orchestratorMaxSteps = resolveOrchestratorMaxSteps(
        isSubagentDelegationEnabled,
      );

      const { systemPrompt, finalMessages } =
        await prepareChatPromptAndMessages({
          chatId,
          userId,
          userName,
          userEmail,
          userMessageId,
          workflowBuilderId,
          isWorkflowBuilderChat,
          isToolCallingModel,
          isInteractiveUiEnabled,
          isApprovalResume,
          decisions: event.data.decisions,
          parkedApprovals,
          accumulator,
          resources,
          activeMessages,
          compactionSummary: sliced.compactionSummary,
          fileAttachments,
          allTools,
          hasKbTool,
          isSubagentDelegationEnabled,
          availableUiTemplates,
          abortSignal: abortController.signal,
          emit,
        });

      const result = streamText(
        buildStreamExecutionConfig({
          resolved,
          resolvedModelId,
          abortSignal: abortController.signal,
          systemPrompt,
          finalMessages,
          allTools,
          hasAnyTools,
          maxSteps: orchestratorMaxSteps,
          reasoningEffort,
          toolApproval,
          experimental_toolApprovalSecret: toolApproval
            ? (env.TOOL_APPROVAL_SECRET ?? env.ENCRYPTION_SECRET)
            : undefined,
        }),
      );

      await executeModelStreamPipeline({
        userId,
        chatId,
        assistantMessageId,
        userMessageId,
        resolvedModelId,
        abortController,
        emit,
        toolSourceMap: mcpState.toolSourceMap,
        toolServerIdMap: mcpState.toolServerIdMap,
        finalMessages,
        hasArtifactTool,
        artifactTools,
        resolved,
        systemPrompt,
        allTools,
        result,
        accumulator,
        persistAbortedResponse,
        reasoningEffort,
        linkedSubagents: ctx.linkedSubagents,
        assistantRowState,
        approvalRound,
        toolApproval,
      });
    } catch (error: unknown) {
      await handleChatExecutionError(
        error,
        abortController.signal,
        chatId,
        assistantMessageId,
        persistAbortedResponse,
        emit,
        assistantRowState.persisted,
        userId,
        accumulator.stagedAttachmentIds,
        accumulator.stagedAttachmentKeys,
        userMessageId,
      );
    } finally {
      chatApprovalRegistry.cancel(assistantMessageId);
      releaseAbortController();
      await mcpCleanup();
    }
  },
);
