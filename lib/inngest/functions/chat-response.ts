import { streamText } from "ai";
import { and, eq } from "drizzle-orm";
import { env } from "@/config/env";
import {
  buildToolApproval,
  isInternalToolBlocked,
  parseInternalToolApprovals,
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
import { sliceThreadFromLatestCompaction } from "@/lib/chat/slice-thread-from-compaction";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { chatChannel } from "@/lib/inngest/chat-channel";
import {
  buildStreamExecutionConfig,
  extractFileAttachments,
  handleChatGenerationError,
  isAbortError,
  loadChatExecutionResources,
  resolveOrchestratorMaxSteps,
  validateModelCapabilities,
} from "@/lib/inngest/chat-response/chat-execution-config";
import { createStreamEmitter } from "@/lib/inngest/chat-response/chat-stream-consumer";
import { persistAbortedAssistantResponse } from "@/lib/inngest/chat-response/complete-assistant-response";
import {
  buildMcpToolPolicyMaps,
  setupChatMcpTools,
} from "@/lib/inngest/chat-response/mcp-tool-setup";
import {
  type ExecutionAccumulator,
  executeModelStreamPipeline,
} from "@/lib/inngest/chat-response/stream-pipeline";
import { buildOrchestratorToolSet } from "@/lib/inngest/chat-response/tool-set-builder";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { loadUserEnabledMcpServers } from "@/lib/mcp/load-user-enabled-mcp-servers";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";
import { wrapSubagentToolsWithApproval } from "@/lib/subagents/wrap-subagent-tools-with-approval";
import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";
import { buildWorkflowBuilderSystemPrompt } from "@/lib/workflows/build-workflow-builder-prompt";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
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
): Promise<void> {
  if (isAbortError(error, signal)) {
    await persistAbortedResponse();
  } else if (!assistantRowPersisted) {
    await deleteScratchpadFiles(assistantMessageId);
  }
  await handleChatGenerationError(error, signal, chatId, emit);
}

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

async function readUserSelection(userMessageId: string, chatId: string) {
  const [row] = await db
    .select({ metadata: message.metadata })
    .from(message)
    .where(and(eq(message.id, userMessageId), eq(message.chatId, chatId)))
    .limit(1);

  return parseMessageMetadata(row?.metadata);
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
  async ({ event }) => {
    const isApprovalResume = event.name === "chat/approval.respond";
    const { chatId, userId, userName, userEmail } = event.data;

    let userMessageId: string = event.data.userMessageId ?? "";
    let model: string | undefined = event.data.model;
    let reasoningEffort: ReasoningEffort | undefined =
      event.data.reasoningEffort;
    let selectedServerIds: string[] | undefined = event.data.selectedServerIds;
    let selectedTools: string[] | undefined = event.data.selectedTools;
    let selectedAgentId: string | undefined = event.data.selectedAgentId;
    const selectedAssistantId: string | undefined =
      event.data.selectedAssistantId;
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
      chatAbortRegistry.register(chatId);

    const ch = chatChannel({ chatId });
    const emit = createStreamEmitter(abortController.signal, ch.stream);

    let mcpCleanup: () => Promise<void> = async () => {};
    let resolvedModelId = model ?? "";
    const accumulator: ExecutionAccumulator = {
      accumulatedText: "",
      accumulatedReasoning: "",
      completedTools: [],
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
      });

    try {
      if (isApprovalResume) {
        const parked = await readParkedApproval(assistantMessageId, chatId);
        if (!parked || parked.meta.pendingApprovals.length === 0) {
          return;
        }
        userMessageId =
          event.data.userMessageId ??
          parked.meta.parentUserMessageId ??
          parked.parentId ??
          "";
        if (!userMessageId) {
          return;
        }

        const userMeta = await readUserSelection(userMessageId, chatId);
        model = userMeta.modelId ?? parked.meta.modelId ?? undefined;
        resolvedModelId = model ?? "";
        reasoningEffort = userMeta.reasoningEffort;
        selectedServerIds = userMeta.selectedServerIds ?? undefined;
        selectedTools = userMeta.selectedTools ?? undefined;
        selectedAgentId = userMeta.assistantId;
        selectedSkillIds = userMeta.selectedSkillIds ?? undefined;
        selectedKbIds = userMeta.selectedKbIds ?? undefined;
        subagentsEnabled = userMeta.subagentsEnabled;
        subagentModelId = userMeta.subagentModelId;
        subagentIds = userMeta.subagentIds;
        approvalMode = userMeta.approvalMode ?? parked.meta.approvalMode;

        accumulator.accumulatedText = parked.content;
        accumulator.accumulatedReasoning = parked.meta.reasoning ?? "";
        accumulator.completedTools = (
          parked.meta.toolData?.toolCalls ?? []
        ).map((tc) => ({
          toolCallId: tc.toolCallId,
          toolName: tc.toolName,
          args: tc.args,
          serverName: tc.serverName,
          result: parked.meta.toolData?.toolResults.find(
            (tr) => tr.toolCallId === tc.toolCallId,
          )?.result,
        }));
        approvalRound = parked.meta.approvalRound;
        parkedApprovals = parked.meta.pendingApprovals;

        for (const pa of parkedApprovals) {
          if (
            !accumulator.completedTools.some(
              (tc) => tc.toolCallId === pa.toolCallId,
            )
          ) {
            accumulator.completedTools.push({
              toolCallId: pa.toolCallId,
              toolName: pa.toolName,
              args: pa.args,
              serverName: pa.serverName,
            });
          }
        }
      }

      await emit({ type: "start", messageId: assistantMessageId });

      const { userSettings, resolved, workerResolved, ctx, thread } =
        await loadChatExecutionResources({
          userId,
          chatId,
          userMessageId,
          model,
          subagentModelId,
          selectedServerIds,
          selectedKbIds,
          selectedAgentId,
          selectedAssistantId,
          selectedSkillIds,
          selectedSubagentIds: subagentIds,
        });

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
      let compactionSummary = sliced.compactionSummary;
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
      const internalToolOverrides = parseInternalToolApprovals(
        userSettings?.internalToolApprovals,
      );
      const { autoApprovedMcpToolsByServer, blockedMcpToolsByServer } =
        buildMcpToolPolicyMaps(ctx.servers, ctx.subagentServers);
      const resolvedApprovalMode: ApprovalMode =
        approvalMode ?? (userSettings?.defaultAutoApprove ? "auto" : "ask");

      const searchedToolNames = accumulator.completedTools.flatMap((t) => {
        if (t.toolName !== "search_app_tools") return [];
        const res = t.result as
          | { tools?: Array<{ name?: unknown }> }
          | undefined;
        if (!res || !Array.isArray(res.tools)) return [];
        return res.tools
          .map((item) => item?.name)
          .filter((name): name is string => typeof name === "string");
      });

      const preUnlockedToolNames = isApprovalResume
        ? new Set([
            ...parkedApprovals.map((a) => a.toolName),
            ...accumulator.completedTools.map((t) => t.toolName),
            ...searchedToolNames,
          ])
        : undefined;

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
        mcpTools: mcpState.mcpTools,
        subagentMcpTools: mcpState.subagentMcpTools,
        toolSourceMap: mcpState.toolSourceMap,
        toolServerIdMap: mcpState.toolServerIdMap,
        selectedTools,
        ctx,
        fileAttachments,
        isMemoryEnabled: userSettings?.memoryEnabled ?? true,
        subagentsEnabled,
        resolved,
        resolvedModelId,
        workerResolved,
        internalToolOverrides,
        preUnlockedToolNames,
        wrapSubagentTools: (workerTools, targetAgent) => {
          const subagentApprovalMap = buildToolApproval(
            Object.keys(workerTools),
            resolvedApprovalMode,
            {
              internalToolOverrides,
              autoApprovedMcpToolsByServer,
              blockedMcpToolsByServer,
              toolServerIdMap: mcpState.toolServerIdMap,
              toolRawNameMap: mcpState.toolRawNameMap,
            },
          );
          return wrapSubagentToolsWithApproval({
            workerTools,
            toolApprovalMap: subagentApprovalMap,
            subagentId: targetAgent.id,
            subagentName: targetAgent.name,
            toolSourceMap: mcpState.toolSourceMap,
            toolServerIdMap: mcpState.toolServerIdMap,
            assistantMessageId,
            chatId,
            abortSignal: abortController.signal,
            emit,
            persistPendingApprovals: async (approvals, round) => {
              const metadata = buildAssistantFinishMetadata({
                model: resolvedModelId,
                reasoning: accumulator.accumulatedReasoning,
                completedTools: accumulator.completedTools,
                pendingApprovals: approvals,
                approvalRound: round,
                parentUserMessageId: userMessageId,
              });
              const updated = await updateAssistantResponse({
                messageId: assistantMessageId,
                chatId,
                content: accumulator.accumulatedText,
                metadata,
              });
              if (updated) {
                assistantRowState.persisted = true;
              } else {
                const created = await persistAssistantResponse({
                  chatId,
                  assistantMessageId,
                  content: accumulator.accumulatedText,
                  parentId: userMessageId,
                  metadata,
                });
                if (!created) {
                  throw new Error("Failed to persist pending approvals");
                }
                assistantRowState.persisted = true;
              }
            },
            getNextRound: () => ++approvalRound,
            maxRounds: env.CHAT_MAX_APPROVAL_ROUNDS,
            refreshApprovalMap: async () => {
              const [latestSettings, latestServers] = await Promise.all([
                getUserSettingsByUserId(userId),
                loadUserEnabledMcpServers(userId),
              ]);
              const latestOverrides = parseInternalToolApprovals(
                latestSettings?.internalToolApprovals,
              );
              const latestPolicies = buildMcpToolPolicyMaps(
                latestServers,
                undefined,
              );
              return buildToolApproval(
                Object.keys(workerTools),
                resolvedApprovalMode,
                {
                  internalToolOverrides: latestOverrides,
                  autoApprovedMcpToolsByServer:
                    latestPolicies.autoApprovedMcpToolsByServer,
                  blockedMcpToolsByServer:
                    latestPolicies.blockedMcpToolsByServer,
                  toolServerIdMap: mcpState.toolServerIdMap,
                  toolRawNameMap: mcpState.toolRawNameMap,
                },
              );
            },
          });
        },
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

      const canvasArtifacts = isWorkflowBuilderChat
        ? []
        : extractThreadCanvasArtifacts(thread);
      const isInteractiveUiEnabled =
        !isWorkflowBuilderChat &&
        !isInternalToolBlocked("interactive_ui", internalToolOverrides) &&
        (selectedTools === undefined ||
          selectedTools.includes(INTERNAL_TOOL_IDS.INTERACTIVE_UI));

      const hasDeniedDecision =
        isApprovalResume &&
        Array.isArray(event.data.decisions) &&
        event.data.decisions.some((d: { approved: boolean }) => !d.approved);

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
                canSaveMemory: Boolean(allTools && "save_memory" in allTools),
                isSubagentDelegationEnabled,
                availableSubagents: ctx.linkedSubagents,
                canvasArtifacts,
                compactionSummary: summary,
                isInteractiveUiEnabled,
              },
            );
        return hasDeniedDecision
          ? `${base}\n\n---\n\n## Tool Approval Policy\nIf the user denied a tool call, do NOT retry that exact tool call. Acknowledge the denial and proceed with alternative approaches or ask the user how they would like to proceed.`
          : base;
      };

      let systemPrompt = await buildEffectiveSystemPrompt(compactionSummary);
      const toolDefinitionsTokens = estimateToolDefinitionsTokens(
        allTools ? Object.keys(allTools) : [],
        isToolCallingModel ? (ctx.servers?.length ?? 0) : 0,
      );

      const maxContextTokens = resolved.modelRow?.contextWindow
        ? Math.floor(resolved.modelRow.contextWindow * 0.85)
        : undefined;

      let effectiveHistory = activeMessages;
      let preAssembledMessages:
        | ReturnType<typeof assembleModelMessages>
        | undefined;
      if (maxContextTokens !== undefined && activeMessages.length > 2) {
        const assembled = assembleModelMessages(activeMessages);
        const estimatedHistoryTokens = assembled.reduce(
          (sum, m) => sum + estimateModelMessageTokens(m),
          0,
        );
        const nonHistoryOverheadTokens =
          estimateTokens(systemPrompt) + toolDefinitionsTokens;

        if (
          estimatedHistoryTokens + nonHistoryOverheadTokens >
          maxContextTokens
        ) {
          try {
            await emit({ type: "compacting" });
            const compacted = await compactChatThread({
              chatId,
              userId,
              thread,
              resolved,
              auto: true,
              reparentUserMessageId: userMessageId,
              abortSignal: abortController.signal,
            });
            compactionSummary = compacted.summary;
            systemPrompt = await buildEffectiveSystemPrompt(compactionSummary);
            effectiveHistory = [thread[thread.length - 1]];
            await emit({ type: "compacted" });
          } catch (err) {
            if (abortController.signal.aborted) {
              throw err;
            }
            log.warn(
              "Auto-compaction failed, falling back to truncation: {error}",
              {
                error: err instanceof Error ? err.message : String(err),
              },
            );
            preAssembledMessages = assembled;
          }
        } else {
          preAssembledMessages = assembled;
        }
      }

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
      const priorStepMessages =
        priorCompletedTools.length > 0
          ? [
              {
                role: "assistant" as const,
                content: priorCompletedTools.map((tc) => ({
                  type: "tool-call" as const,
                  toolCallId: tc.toolCallId,
                  toolName: tc.toolName,
                  input: tc.args ?? {},
                })),
              },
              {
                role: "tool" as const,
                content: priorCompletedTools.map((tc) => ({
                  type: "tool-result" as const,
                  toolCallId: tc.toolCallId,
                  toolName: tc.toolName,
                  output: {
                    type: "text" as const,
                    value:
                      typeof tc.result === "string"
                        ? tc.result
                        : JSON.stringify(tc.result ?? "Task completed"),
                  },
                })),
              },
            ]
          : [];
      const finalMessages =
        isApprovalResume && parkedApprovals.length > 0
          ? [
              ...preparedMessages,
              ...priorStepMessages,
              ...buildApprovalResumeMessages(
                parkedApprovals,
                event.data.decisions,
              ),
            ]
          : preparedMessages;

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
      );
    } finally {
      chatApprovalRegistry.cancel(assistantMessageId);
      releaseAbortController();
      await mcpCleanup();
    }
  },
);
