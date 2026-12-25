import { reconcileStagedAttachments } from "@/lib/chat/cleanup-staged-attachments";
import { expandUiTemplateSnapshots } from "@/lib/chat/expand-ui-template-snapshots";
import { saveOrUpdateAssistantResponse } from "@/lib/chat/persist-response";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { executeToolDownloadFallback } from "@/lib/chat/tool-download-fallback";
import { cleanupOrphanScratchpadIfMissing } from "@/lib/inngest/chat-response/complete-assistant-response/cleanup-orphan-scratchpad";
import { persistAbortedAssistantResponse } from "@/lib/inngest/chat-response/complete-assistant-response/persist-aborted-assistant-response";
import { getLogger } from "@/lib/logger";
import type { CompleteAssistantResponseParams } from "@/types/chat/complete-assistant-response-params";

const log = getLogger(["app", "inngest", "chat", "response"]);
const MAX_FINISH_UI_SNAPSHOTS_BYTES = 256 * 1024;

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
    userId,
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
    stagedAttachmentIds,
    stagedAttachmentKeys,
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

  const uiSnapshots = userId
    ? await expandUiTemplateSnapshots(userId, accumulatedText)
    : undefined;

  const metadata = buildAssistantFinishMetadata({
    model: resolvedModelId,
    reasoning: accumulatedReasoning,
    completedTools,
    usage,
    finishReason,
    uiSnapshots,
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
      userId,
      stagedAttachmentIds,
      stagedAttachmentKeys,
    });
    return;
  }

  // Persist completed assistant message to database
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
    await cleanupOrphanScratchpadIfMissing(
      chatId,
      userMessageId,
      assistantMessageId,
      true,
    );
    return;
  }

  const serializedUiSnapshots =
    uiSnapshots && Object.keys(uiSnapshots).length > 0
      ? JSON.stringify(uiSnapshots)
      : undefined;
  const uiSnapshotsBytes = serializedUiSnapshots
    ? Buffer.byteLength(serializedUiSnapshots, "utf8")
    : 0;
  const finishUiSnapshots =
    serializedUiSnapshots && uiSnapshotsBytes <= MAX_FINISH_UI_SNAPSHOTS_BYTES
      ? uiSnapshots
      : undefined;
  if (serializedUiSnapshots && !finishUiSnapshots) {
    log.warn(
      "Dropping finish uiSnapshots exceeding byte cap (messageId: {assistantMessageId}, bytes: {bytes}, max: {max})",
      {
        assistantMessageId,
        bytes: uiSnapshotsBytes,
        max: MAX_FINISH_UI_SNAPSHOTS_BYTES,
      },
    );
  }

  await emit({
    type: "finish",
    finishReason,
    usage,
    ...(finishUiSnapshots ? { uiSnapshots: finishUiSnapshots } : {}),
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
