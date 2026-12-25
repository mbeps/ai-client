"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { getChat } from "@/actions/chats/get-chat";
import { respondToToolApproval } from "@/actions/chats/respond-to-tool-approval";
import {
  applySyncedAssistantMessage,
  findMatchingAssistantMessage,
  handleSyncError,
  hasValidSyncTarget,
  isChatInStore,
  resolveSyncTargetParentId,
} from "@/hooks/chat/stream/use-stream-db-sync";
import { executeStreamResponse } from "@/hooks/chat/stream/use-stream-dispatch";
import {
  dispatchWorkspaceStoreReloads,
  useStreamEventHandlers,
} from "@/hooks/chat/stream/use-stream-event-handlers";
import { useStreamRealtimeChannel } from "@/hooks/chat/stream/use-stream-realtime";
import {
  resetStreamRefs,
  useStreamMountRejoin,
  useStreamRefs,
  useStreamState,
  useStreamStore,
} from "@/hooks/chat/stream/use-stream-state-hooks";
import { executeStopStream } from "@/hooks/chat/stream/use-stream-stop";
import { useStreamWatchdog } from "@/hooks/chat/stream/use-stream-watchdog";
import { useApiError } from "@/hooks/use-api-error";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import type { Attachment } from "@/types/attachment/attachment";
import type { ToolResult } from "@/types/chat/tool-result";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalDecision, ApprovalMode } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Orchestrates AI response generation using Inngest background jobs and Inngest Realtime.
 *
 * Dispatches durable generation jobs that continue in the background even if the user
 * navigates away or refreshes the page. Listens to token deltas, reasoning, and tool calls
 * in real-time over the Inngest Realtime chat channel.
 *
 * @param chatId - Target chat session ID for message persistence.
 * @param options - Optional callbacks: onDone invoked with final content string on stream completion.
 * @returns isLoading, streaming content/reasoning/tool-call state, streamResponse, stopStream.
 * @see ChatUI for the primary consumer.
 * @author Maruf Bepary
 */
export function useStreamResponse(
  chatId: string,
  options?: {
    onDone?: (
      content: string,
      toolResults?: readonly (ToolCallState | ToolResult)[],
    ) => void;
  },
) {
  const { handleApiError } = useApiError();
  const onDoneRef = useRef(options?.onDone);
  onDoneRef.current = options?.onDone;
  const stableOnDone = useCallback(
    (
      content: string,
      toolResults?: readonly (ToolCallState | ToolResult)[],
    ) => {
      onDoneRef.current?.(content, toolResults);
    },
    [],
  );
  const { addMessage, upsertChat, updateMessageAttachments, currentChat } =
    useStreamStore(chatId);
  const streamState = useStreamState();
  const streamRefs = useStreamRefs();

  const {
    isStreaming,
    setIsStreaming,
    streamingContent,
    streamingReasoning,
    activeToolCalls,
    assistantMessageId,
    chatNotFound,
    setChatNotFound,
    pendingApprovals,
    setPendingApprovals,
    approvalsDisabled,
    setApprovalsDisabled,
    resetStreamingState,
    streamSetters,
  } = streamState;

  const activeLeaf = useMemo(() => {
    if (!currentChat?.currentLeafId) return undefined;
    return currentChat.messages?.[currentChat.currentLeafId];
  }, [currentChat]);

  const activeLeafRef = useRef(activeLeaf);
  activeLeafRef.current = activeLeaf;
  const pendingApprovalsRef = useRef(pendingApprovals);
  pendingApprovalsRef.current = pendingApprovals;

  const syncFromDb = useCallback(async () => {
    if (!isChatInStore(chatId)) return false;

    const epoch = getHydrationEpoch();
    try {
      const res = await getChat(chatId);
      if (getHydrationEpoch() !== epoch) return false;
      if (!res.ok) {
        handleSyncError(res.error, setChatNotFound, resetStreamingState);
        return false;
      }
      const data = res.value;
      const userMsgId = streamRefs.pendingRef.current.userMessageId;
      const assistantId = streamRefs.assistantMessageIdRef.current;
      const targetParentId = resolveSyncTargetParentId(
        userMsgId,
        activeLeafRef.current,
      );

      if (!hasValidSyncTarget(assistantId, targetParentId)) {
        return false;
      }

      const assistantMsg = findMatchingAssistantMessage(
        data.messages,
        assistantId,
        targetParentId,
      );

      if (assistantMsg) {
        if (streamRefs.awaitingApprovalRef.current) {
          const meta = parseMessageMetadata(assistantMsg.metadata);
          if (meta.pendingApprovals.length > 0 && meta.finishReason === null) {
            const currentIds = pendingApprovalsRef.current
              .map((a) => a.approvalId)
              .join(" ");
            const dbIds = meta.pendingApprovals
              .map((a) => a.approvalId)
              .join(" ");
            if (dbIds !== currentIds) {
              streamRefs.lastChunkTimeRef.current = Date.now();
              setPendingApprovals(meta.pendingApprovals);
              setApprovalsDisabled(false);
            }
            return false;
          }

          if (meta.finishReason === null) {
            streamRefs.awaitingApprovalRef.current = false;
            streamRefs.lastChunkTimeRef.current = Date.now();
            setPendingApprovals([]);
            setApprovalsDisabled(false);
            return false;
          }
        }

        applySyncedAssistantMessage(
          chatId,
          data,
          assistantMsg,
          upsertChat,
          stableOnDone,
        );
        const syncedMeta = parseMessageMetadata(assistantMsg.metadata);
        dispatchWorkspaceStoreReloads(syncedMeta.toolData?.toolResults);
        resetStreamingState();
        return true;
      }
    } catch (err) {
      if (getHydrationEpoch() !== epoch) return false;
      handleSyncError(err, setChatNotFound, resetStreamingState);
    }
    return false;
  }, [
    chatId,
    upsertChat,
    stableOnDone,
    resetStreamingState,
    setApprovalsDisabled,
    setPendingApprovals,
    streamRefs,
    setChatNotFound,
  ]);

  useStreamMountRejoin(
    chatId,
    currentChat,
    activeLeaf,
    isStreaming,
    syncFromDb,
    streamRefs,
    streamSetters,
  );

  const { handleStreamEvent } = useStreamEventHandlers({
    chatId,
    onDone: stableOnDone,
    upsertChat,
    addMessage,
    handleApiError,
    resetStreamingState,
    streamRefs,
    streamSetters,
  });

  const realtime = useStreamRealtimeChannel(
    chatId,
    chatNotFound,
    setChatNotFound,
    resetStreamingState,
    handleStreamEvent,
  );

  const prevChatIdRef = useRef(chatId);

  useEffect(() => {
    const prevChatId = prevChatIdRef.current;
    prevChatIdRef.current = chatId;
    // Preserve in-flight stream state when transitioning from draft ("") to a newly created chat ID
    if (prevChatId === "" && chatId !== "") {
      return;
    }

    resetStreamRefs(streamRefs);
    resetStreamingState();
    setChatNotFound(false);
  }, [chatId, streamRefs, resetStreamingState, setChatNotFound]);

  useStreamWatchdog(
    chatId,
    isStreaming,
    chatNotFound,
    realtime.connectionStatus,
    realtime.error,
    syncFromDb,
    setIsStreaming,
    streamRefs,
  );

  const isLoading = isStreaming;
  const isStreamingReasoning =
    isStreaming &&
    !!streamingReasoning &&
    !streamingContent &&
    activeToolCalls.length === 0;

  const stopStream = useCallback(async () => {
    await executeStopStream(
      chatId,
      addMessage,
      resetStreamingState,
      streamRefs,
    );
  }, [chatId, addMessage, resetStreamingState, streamRefs]);

  const submitToolApprovals = useCallback(
    async (
      targetAssistantMessageId: string,
      decisions: ApprovalDecision[],
    ): Promise<boolean> => {
      setApprovalsDisabled(true);
      let res: Awaited<ReturnType<typeof respondToToolApproval>>;
      try {
        res = await respondToToolApproval({
          assistantMessageId: targetAssistantMessageId,
          decisions,
        });
      } catch (error) {
        setApprovalsDisabled(false);
        handleApiError(
          error,
          error instanceof Error
            ? error.message
            : "Failed to submit tool approval",
        );
        return false;
      }

      if (!res.ok) {
        setApprovalsDisabled(false);
        handleApiError(
          res.error,
          res.error.message || "Failed to submit tool approval",
        );
        return false;
      }

      streamRefs.awaitingApprovalRef.current = false;
      streamRefs.lastChunkTimeRef.current = Date.now();
      setPendingApprovals([]);
      setIsStreaming(true);
      return true;
    },
    [
      handleApiError,
      setApprovalsDisabled,
      setIsStreaming,
      setPendingApprovals,
      streamRefs,
    ],
  );

  const streamResponse = useCallback(
    async (
      userMsgId: string,
      content: string,
      parentId: string | null,
      attachments: Attachment[] = [],
      model = "",
      selectedServerIds: string[] = [],
      selectedTools: string[] = [],
      selectedPromptId?: string | string[],
      selectedAssistantId?: string,
      selectedKbIds: string[] = [],
      selectedSkillIds: string[] = [],
      subagentsEnabled?: boolean,
      subagentModelId?: string,
      reasoningEffort?: ReasoningEffort,
      subagentIds?: string[],
      approvalMode?: ApprovalMode,
      overrideChatId?: string,
      onOptimisticMessage?: () => void,
    ): Promise<boolean> => {
      const promptIds = Array.isArray(selectedPromptId)
        ? selectedPromptId
        : selectedPromptId
          ? [selectedPromptId]
          : [];

      return executeStreamResponse({
        chatId: overrideChatId || chatId,
        userMsgId,
        content,
        parentId,
        attachments,
        model,
        selectedServerIds,
        selectedTools,
        selectedPromptIds: promptIds,
        selectedAssistantId,
        selectedKbIds,
        selectedSkillIds,
        subagentsEnabled,
        subagentModelId,
        subagentIds,
        reasoningEffort,
        approvalMode,
        addMessage,
        onOptimisticMessage,
        updateMessageAttachments,
        handleApiError,
        resetStreamingState,
        setIsStreaming,
        setChatNotFound,
        refs: streamRefs,
      });
    },
    [
      chatId,
      addMessage,
      updateMessageAttachments,
      handleApiError,
      resetStreamingState,
      setIsStreaming,
      setChatNotFound,
      streamRefs,
    ],
  );

  return {
    isLoading,
    streamingContent,
    streamingReasoning,
    isStreamingReasoning,
    activeToolCalls,
    assistantMessageId,
    pendingApprovals,
    approvalsDisabled,
    submitToolApprovals,
    streamResponse,
    stopStream,
  };
}
