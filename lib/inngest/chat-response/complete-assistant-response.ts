import type { LanguageModelUsage, ToolSet } from "ai";
import { hasExistingAssistantMessage } from "@/lib/chat/has-existing-assistant-message";
import {
  persistAssistantResponse,
  updateAssistantResponse,
} from "@/lib/chat/persist-response";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { executeToolDownloadFallback } from "@/lib/chat/tool-download-fallback";
import type { ChatStreamEvent } from "@/lib/inngest/chat-channel";
import type { CompletedToolRecord } from "@/lib/inngest/chat-response/chat-response-types";
import { getLogger } from "@/lib/logger";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Represents complete assistant response params.
 *
 * @author Maruf Bepary
 */
export interface CompleteAssistantResponseParams {
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  accumulatedText: string;
  accumulatedReasoning: string;
  resolvedModelId: string;
  completedTools: CompletedToolRecord[];
  allTools?: ToolSet;
  toolSourceMap: Record<string, string>;
  safeFinishReason: Promise<string>;
  safeUsage: Promise<LanguageModelUsage | undefined>;
  abortSignal: AbortSignal;
  emit: (data: ChatStreamEvent) => Promise<void>;
  isUpdate?: boolean;
  toolApproval?: Record<string, unknown>;
}

/**
 * Executes download fallback, builds metadata, persists assistant message, and emits finish event.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function completeAssistantResponse(
  params: CompleteAssistantResponseParams,
): Promise<void> {
  const {
    chatId,
    assistantMessageId,
    userMessageId,
    accumulatedText,
    accumulatedReasoning,
    resolvedModelId,
    completedTools,
    allTools,
    toolSourceMap,
    safeFinishReason,
    safeUsage,
    abortSignal,
    emit,
    isUpdate,
    toolApproval,
  } = params;

  if (allTools) {
    await executeToolDownloadFallback({
      completedTools,
      activeTools: allTools,
      toolSourceMap,
      emit,
      abortSignal,
      toolApproval,
    });
  }

  const finishReason = await safeFinishReason;
  const usage = await safeUsage;

  const metadata = buildAssistantFinishMetadata({
    model: resolvedModelId,
    reasoning: accumulatedReasoning,
    completedTools,
    usage,
    finishReason,
  });

  // Pre-persistence abort check: halt if aborted during completion processing
  if (abortSignal.aborted) {
    log.info(
      "Chat generation cleanly aborted before persistence (chatId: {chatId})",
      { chatId },
    );
    await persistAbortedAssistantResponse({
      chatId,
      assistantMessageId,
      userMessageId,
      resolvedModelId,
      accumulatedText,
      accumulatedReasoning,
      completedTools,
      isUpdate,
    });
    return;
  }

  // Persist completed assistant message to database
  const persisted = isUpdate
    ? await updateAssistantResponse({
        messageId: assistantMessageId,
        chatId,
        content: accumulatedText,
        metadata,
      })
    : await persistAssistantResponse({
        chatId,
        assistantMessageId,
        content: accumulatedText,
        parentId: userMessageId,
        metadata,
      });

  if (!persisted) {
    const exists = await hasExistingAssistantMessage(
      chatId,
      userMessageId,
      assistantMessageId,
    );
    if (!exists) {
      log.info(
        "Chat was deleted concurrently; skipping completion emit (chatId: {chatId})",
        { chatId },
      );
      await deleteScratchpadFiles(assistantMessageId);
    }
    return;
  }

  await emit({
    type: "finish",
    finishReason,
    usage,
  });

  log.info(
    "Chat response successfully generated and persisted (chatId: {chatId}, messageId: {assistantMessageId})",
    { chatId, assistantMessageId },
  );
}

/**
 * Persists an aborted or stopped assistant response with partial content.
 *
 * @param params - Persist abort parameters
 * @returns true if persisted or already exists, false if skipped or deleted
 * @author Maruf Bepary
 */
export async function persistAbortedAssistantResponse(params: {
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  resolvedModelId: string;
  accumulatedText: string;
  accumulatedReasoning: string;
  completedTools: CompletedToolRecord[];
  isUpdate?: boolean;
}): Promise<boolean> {
  const {
    chatId,
    assistantMessageId,
    userMessageId,
    resolvedModelId,
    accumulatedText,
    accumulatedReasoning,
    completedTools,
    isUpdate,
  } = params;

  if (
    !accumulatedText &&
    !accumulatedReasoning &&
    completedTools.length === 0
  ) {
    await deleteScratchpadFiles(assistantMessageId);
    return false;
  }

  const metadata = buildAssistantFinishMetadata({
    model: resolvedModelId,
    reasoning: accumulatedReasoning,
    completedTools,
    usage: undefined,
    finishReason: "stop",
    stopped: true,
  });

  const persisted = isUpdate
    ? await updateAssistantResponse({
        messageId: assistantMessageId,
        chatId,
        content: accumulatedText,
        metadata,
      })
    : await persistAssistantResponse({
        chatId,
        assistantMessageId,
        content: accumulatedText,
        parentId: userMessageId,
        metadata,
      });

  if (!persisted) {
    const exists = await hasExistingAssistantMessage(
      chatId,
      userMessageId,
      assistantMessageId,
    );
    if (!exists) {
      await deleteScratchpadFiles(assistantMessageId);
      return false;
    }
  }

  return true;
}
