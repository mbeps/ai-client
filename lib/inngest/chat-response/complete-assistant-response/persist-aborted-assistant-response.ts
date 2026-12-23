import { reconcileStagedAttachments } from "@/lib/chat/cleanup-staged-attachments";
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
    userId,
    stagedAttachmentIds,
    stagedAttachmentKeys,
  } = params;

  if (
    !accumulatedText &&
    !accumulatedReasoning &&
    completedTools.length === 0
  ) {
    await reconcileStagedAttachments({
      userId,
      chatId,
      userMessageId,
      assistantMessageId,
      stagedAttachmentIds,
      stagedAttachmentKeys,
    });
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
    userId,
    attachmentIds: stagedAttachmentIds,
  });

  if (!persisted) {
    await reconcileStagedAttachments({
      userId,
      chatId,
      userMessageId,
      assistantMessageId,
      stagedAttachmentIds,
      stagedAttachmentKeys,
    });
    return cleanupOrphanScratchpadIfMissing(
      chatId,
      userMessageId,
      assistantMessageId,
    );
  }

  return true;
}
