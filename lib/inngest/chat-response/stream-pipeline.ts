import type { streamText, ToolSet } from "ai";
import { env } from "@/config/env";
import {
  persistAssistantResponse,
  updateAssistantResponse,
} from "@/lib/chat/persist-response";
import type { prepareChatMessages } from "@/lib/chat/prepare-chat-messages";
import type { resolveProvider } from "@/lib/chat/resolve-provider";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import type { CompletedToolRecord } from "@/lib/inngest/chat-response/chat-response-types";
import {
  consumeModelStream,
  type createStreamEmitter,
} from "@/lib/inngest/chat-response/chat-stream-consumer";
import {
  needsFallbackSynthesis,
  runSynthesisFallbackPass,
} from "@/lib/inngest/chat-response/chat-synthesis-pass";
import { completeAssistantResponse } from "@/lib/inngest/chat-response/complete-assistant-response";
import { getLogger } from "@/lib/logger";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Agent } from "@/types/agent/agent";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Mutable state tracker for stream text, reasoning, and completed tools.
 */
export interface ExecutionAccumulator {
  accumulatedText: string;
  accumulatedReasoning: string;
  completedTools: CompletedToolRecord[];
}

/**
 * Executes model streaming, handling user aborts, fallback synthesis, and final assistant persistence.
 */
export async function executeModelStreamPipeline(options: {
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  resolvedModelId: string;
  abortController: AbortController;
  emit: ReturnType<typeof createStreamEmitter>;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  finalMessages: ReturnType<typeof prepareChatMessages>;
  hasArtifactTool: boolean;
  artifactTools: ToolSet;
  resolved: Awaited<ReturnType<typeof resolveProvider>>;
  systemPrompt: string;
  allTools: ToolSet | undefined;
  result: ReturnType<typeof streamText>;
  accumulator: ExecutionAccumulator;
  persistAbortedResponse: () => Promise<boolean>;
  reasoningEffort?: ReasoningEffort;
  linkedSubagents?: readonly Agent[];
  assistantRowState: { persisted: boolean };
  approvalRound: number;
  toolApproval?: Record<string, "not-applicable" | "user-approval">;
}): Promise<void> {
  const {
    chatId,
    assistantMessageId,
    userMessageId,
    resolvedModelId,
    abortController,
    emit,
    toolSourceMap,
    toolServerIdMap,
    finalMessages,
    hasArtifactTool,
    artifactTools,
    resolved,
    systemPrompt,
    allTools,
    result,
    accumulator,
    persistAbortedResponse,
    linkedSubagents,
    assistantRowState,
    approvalRound,
    toolApproval,
  } = options;

  const safeFinishReason = Promise.resolve(result.finishReason).catch(
    () => "stop",
  );
  const safeUsage = Promise.resolve(result.usage).catch(() => undefined);

  const streamState = await consumeModelStream(
    result.fullStream,
    abortController.signal,
    emit,
    toolSourceMap,
    accumulator.completedTools,
    linkedSubagents,
    {
      toolServerIdMap,
      round: approvalRound + 1,
      maxRounds: env.CHAT_MAX_APPROVAL_ROUNDS,
    },
  );

  accumulator.accumulatedText += streamState.accumulatedText;
  accumulator.accumulatedReasoning += streamState.accumulatedReasoning;

  if (streamState.aborted) {
    log.info("Stream loop aborted by user (chatId: {chatId})", { chatId });
    await persistAbortedResponse();
    return;
  }

  if (streamState.pendingApprovals.length > 0) {
    const round = approvalRound + 1;
    const metadata = buildAssistantFinishMetadata({
      model: resolvedModelId,
      reasoning: accumulator.accumulatedReasoning,
      completedTools: accumulator.completedTools,
      pendingApprovals: streamState.pendingApprovals,
      approvalRound: round,
      parentUserMessageId: userMessageId,
    });

    const persisted = assistantRowState.persisted
      ? await updateAssistantResponse({
          messageId: assistantMessageId,
          chatId,
          content: accumulator.accumulatedText,
          metadata,
        })
      : await persistAssistantResponse({
          chatId,
          assistantMessageId,
          content: accumulator.accumulatedText,
          parentId: userMessageId,
          metadata,
        });

    if (!persisted) {
      return;
    }

    assistantRowState.persisted = true;
    await emit({
      type: "tool-approval-required",
      approvals: streamState.pendingApprovals,
      round,
    });
    return;
  }

  if (
    needsFallbackSynthesis(
      abortController.signal.aborted,
      accumulator.accumulatedText,
      accumulator.completedTools.length,
    )
  ) {
    const synthState = await runSynthesisFallbackPass({
      chatId,
      finalMessages,
      completedTools: accumulator.completedTools,
      hasArtifactTool,
      artifactTools,
      resolved,
      resolvedModelId,
      abortController,
      systemPrompt,
      emit,
      toolSourceMap,
      reasoningEffort: options.reasoningEffort,
      toolApproval,
    });
    accumulator.accumulatedText += synthState.text;
    accumulator.accumulatedReasoning += synthState.reasoning;
  }

  if (abortController.signal.aborted) {
    log.info("Chat generation cleanly aborted by user (chatId: {chatId})", {
      chatId,
    });
    await persistAbortedResponse();
    return;
  }

  await completeAssistantResponse({
    chatId,
    assistantMessageId,
    userMessageId,
    accumulatedText: accumulator.accumulatedText,
    accumulatedReasoning: accumulator.accumulatedReasoning,
    resolvedModelId,
    completedTools: accumulator.completedTools,
    allTools,
    toolSourceMap,
    safeFinishReason,
    safeUsage,
    abortSignal: abortController.signal,
    emit,
    isUpdate: assistantRowState.persisted,
    toolApproval,
  });
}
