import { saveOrUpdateAssistantResponse } from "@/lib/chat/persist-response";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { cleanupOrphanScratchpadIfMissing } from "@/lib/inngest/chat-response/complete-assistant-response/cleanup-orphan-scratchpad";
import type { PersistAbortedAssistantResponseParams } from "@/lib/inngest/chat-response/complete-assistant-response/types/persist-aborted-assistant-response-params";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";

export async function persistAbortedAssistantResponse(
  params: PersistAbortedAssistantResponseParams,
): Promise<boolean> {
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

  const persisted = await saveOrUpdateAssistantResponse({
    chatId,
    assistantMessageId,
    parentId: userMessageId,
    content: accumulatedText,
    metadata,
    isUpdate,
  });

  if (!persisted) {
    return cleanupOrphanScratchpadIfMissing(
      chatId,
      userMessageId,
      assistantMessageId,
    );
  }

  return true;
}
