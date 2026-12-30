import { reconcileStagedAttachments } from "@/lib/chat/cleanup-staged-attachments";
import { saveOrUpdateAssistantResponse } from "@/lib/chat/persist-response";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { cleanupOrphanScratchpadIfMissing } from "@/lib/inngest/chat-response/complete-assistant-response/cleanup-orphan-scratchpad";
import { deleteScratchpadFiles } from "@/lib/subagents/delete-scratchpad-files";
import type { PersistAbortedAssistantResponseParams } from "@/types/chat/persist-aborted-assistant-response-params";

/**
 * Persists partial assistant output when a streaming response is aborted.
 * If no text, reasoning, or tool results were produced, reconciles staged attachments
 * and removes scratchpad files instead of saving an empty message.
 *
 * @param params - Stream state and identifiers for the aborted response
 * @returns `true` if a partial message was saved or still exists, `false` if discarded
 * @author Maruf Bepary
 */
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
    stoppedRunId,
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
    stoppedRunId,
    pendingApprovals: [],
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
