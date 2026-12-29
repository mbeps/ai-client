import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { getChat } from "@/actions/chats/get-chat";
import { findMatchingAssistantMessage } from "@/hooks/chat/stream/use-stream-db-sync";
import {
  clearInflightState,
  restoreCachedStreamState,
  saveInflightState,
} from "@/hooks/chat/stream/use-stream-inflight-state";
import { extractWorkspaceChangesFromToolResults } from "@/lib/chat/extract-workspace-changes";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { applyToolResultEvent } from "@/lib/chat/stream/apply-tool-result-event";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { applyToolCallEvent } from "@/lib/chat/stream/handle-stream-tool-calls";
import { isAccessOrNotFoundError } from "@/lib/error/is-access-or-not-found-error";
import { parseStreamError } from "@/lib/error/parse-stream-error";
import { getLogger } from "@/lib/logger";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import type { AddMessageParams } from "@/types/chat/add-message-params";
import type { Chat } from "@/types/chat/chat";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";
import type { ToolResult } from "@/types/chat/tool-result";
import type {
  PendingRefState,
  StreamDeltaRefs,
  StreamDeltaSetters,
  StreamRefsObject,
} from "@/types/hooks/chat/stream/use-stream-types";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "stream"]);

/**
 * Applies incoming streaming delta chunks (text, reasoning, tool-call, tool-result) to state.
 *
 * @param event - SSE streaming chunk event
 * @param refs - Mutable stream tracking refs
 * @param setters - State dispatch setters
 * @author Maruf Bepary
 */
function applyStreamDelta(
  event: Extract<
    ChatStreamEvent,
    | { type: "start" }
    | { type: "text-delta" }
    | { type: "reasoning-delta" }
    | { type: "tool-call" }
    | { type: "tool-result" }
  >,
  refs: StreamDeltaRefs,
  setters: StreamDeltaSetters,
) {
  refs.lastChunkTimeRef.current = Date.now();
  setters.setIsStreaming(true);

  switch (event.type) {
    case "start":
      refs.assistantMessageIdRef.current = event.messageId;
      setters.setAssistantMessageId(event.messageId);
      break;
    case "text-delta":
      refs.accumulatedTextRef.current += event.text;
      setters.setStreamingContent(refs.accumulatedTextRef.current);
      break;
    case "reasoning-delta":
      refs.accumulatedReasoningRef.current += event.reasoning;
      setters.setStreamingReasoning(refs.accumulatedReasoningRef.current);
      break;
    case "tool-call":
      refs.activeToolCallsRef.current = applyToolCallEvent(
        refs.activeToolCallsRef.current,
        event,
      );
      setters.setActiveToolCalls([...refs.activeToolCallsRef.current]);
      break;
    case "tool-result":
      refs.activeToolCallsRef.current = applyToolResultEvent(
        refs.activeToolCallsRef.current,
        event,
      );
      setters.setActiveToolCalls([...refs.activeToolCallsRef.current]);
      break;
  }
}

/**
 * Refetches complete chat from DB when rejoining client receives finish event.
 *
 * @param chatId - Chat identifier
 * @param upsertChat - Store action to update chat
 * @param userMsgId - Initiating user message ID
 * @param assistantId - Generated assistant message ID
 * @param onDone - Optional completion callback
 * @author Maruf Bepary
 */
async function executeRejoinFinish(
  chatId: string,
  upsertChat: (chat: Chat) => void,
  userMsgId: string | null,
  assistantId: string | null,
  onDone?: (
    content: string,
    toolResults?: readonly (ToolCallState | ToolResult)[],
  ) => void,
) {
  const chatExists = Boolean(useAppStore.getState().chats?.[chatId]);
  if (!chatId || !chatExists) return;

  const epoch = getHydrationEpoch();
  try {
    const res = await getChat(chatId);
    if (getHydrationEpoch() !== epoch) return;
    if (!res.ok) {
      if (!isAccessOrNotFoundError(res.error)) {
        log.error("Failed to refetch chat on rejoin finish", {
          error: res.error,
        });
      }
      return;
    }
    const data = res.value;
    const fullChat = buildChatFromRows(data);
    upsertChat(fullChat);

    const assistantMsg = findMatchingAssistantMessage(
      data.messages,
      assistantId,
      userMsgId,
    );

    if (assistantMsg) {
      const syncedMeta = parseMessageMetadata(assistantMsg.metadata);
      dispatchWorkspaceStoreReloads(syncedMeta.toolData?.toolResults);
      if (onDone) {
        onDone(assistantMsg.content, syncedMeta.toolData?.toolResults);
      }
    }
  } catch (err) {
    if (getHydrationEpoch() !== epoch) return;
    if (!isAccessOrNotFoundError(err)) {
      log.error("Failed to refetch chat on rejoin finish", { error: err });
    }
  }
}

/**
 * Dispatches background store reloads for any workspace domains mutated by completed tools.
 *
 * @param toolResults - Completed tool calls/results array
 * @author Maruf Bepary
 */
export function dispatchWorkspaceStoreReloads(toolResults: unknown): void {
  const changedDomains = extractWorkspaceChangesFromToolResults(toolResults);
  if (changedDomains.size === 0) return;

  const store = useAppStore.getState();
  if (changedDomains.has("skills")) void store.loadSkills();
  if (changedDomains.has("projects")) void store.loadProjects();
  if (changedDomains.has("agents")) void store.loadAgents();
  if (changedDomains.has("prompts")) void store.loadPrompts();
  if (changedDomains.has("workflows")) void store.loadWorkflows();
  if (changedDomains.has("memories")) void store.loadMemories();
}

/**
 * Builds assistant message with metadata, adds to store, and calls onDone callback.
 *
 * @param params - Finish execution properties including text, reasoning, tool calls, and callbacks
 * @author Maruf Bepary
 */
function executeStandardFinish(params: {
  chatId: string;
  event: Extract<ChatStreamEvent, { type: "finish" }>;
  text: string;
  reasoning: string;
  activeToolCalls: ToolCallState[];
  assistantId: string | null;
  pending: PendingRefState;
  addMessage: (chatId: string, msg: AddMessageParams) => void;
  onDone?: (
    content: string,
    toolResults?: readonly (ToolCallState | ToolResult)[],
  ) => void;
}) {
  const completedTools = params.activeToolCalls.filter(
    (tc) => tc.status === "complete",
  );

  if (!params.text && !params.reasoning && completedTools.length === 0) return;

  const resolvedAssistantId = params.assistantId || crypto.randomUUID();
  const durationMs = Date.now() - params.pending.startTime;

  dispatchWorkspaceStoreReloads(completedTools);

  const metadata = buildAssistantFinishMetadata({
    model: params.pending.model,
    reasoning: params.reasoning,
    completedTools,
    usage: params.event.usage,
    finishReason: params.event.finishReason,
    durationMs,
    uiSnapshots: params.event.uiSnapshots,
  });

  params.addMessage(params.chatId, {
    role: "assistant",
    content: params.text,
    parentId: params.pending.userMessageId,
    id: resolvedAssistantId,
    metadata,
    reasoning: params.reasoning || undefined,
  });

  if (params.onDone) {
    params.onDone(params.text, completedTools);
  }
}

/**
 * Hook providing handleStreamEvent callback dispatching stream deltas, finish, and error events.
 *
 * @param params - Configuration parameters containing chatId, stores, refs, and setters
 * @returns Object with handleStreamEvent callback
 * @author Maruf Bepary
 */
export function useStreamEventHandlers(params: {
  chatId: string;
  onDone?: (
    content: string,
    toolResults?: readonly (ToolCallState | ToolResult)[],
  ) => void;
  upsertChat: (chat: Chat) => void;
  addMessage: (chatId: string, msg: AddMessageParams) => void;
  handleApiError: (err: unknown) => boolean;
  resetStreamingState: () => void;
  streamRefs: StreamRefsObject;
  streamSetters: StreamDeltaSetters;
}) {
  const {
    chatId,
    onDone,
    upsertChat,
    addMessage,
    handleApiError,
    resetStreamingState,
    streamRefs,
    streamSetters,
  } = params;

  const isCompactingRef = useRef(false);

  const handleRejoinFinish = useCallback(async () => {
    await executeRejoinFinish(
      chatId,
      upsertChat,
      streamRefs.pendingRef.current.userMessageId,
      streamRefs.assistantMessageIdRef.current,
      onDone,
    );
  }, [chatId, upsertChat, onDone, streamRefs]);

  const handleStandardFinish = useCallback(
    (event: Extract<ChatStreamEvent, { type: "finish" }>) => {
      executeStandardFinish({
        chatId,
        event,
        text: streamRefs.accumulatedTextRef.current,
        reasoning: streamRefs.accumulatedReasoningRef.current,
        activeToolCalls: streamRefs.activeToolCallsRef.current,
        assistantId: streamRefs.assistantMessageIdRef.current,
        pending: streamRefs.pendingRef.current,
        addMessage,
        onDone,
      });
    },
    [chatId, addMessage, onDone, streamRefs],
  );

  const handleStreamEvent = useCallback(
    async (event: ChatStreamEvent) => {
      if (streamRefs.stoppedRef.current) return;
      if (streamRefs.pendingRef.current.userMessageId === null) {
        streamRefs.rejoinedRef.current = true;
      }

      if (event.type === "compacting") {
        isCompactingRef.current = true;
        toast.loading("Compacting conversation...", {
          id: `auto-compact-${chatId}`,
        });
        return;
      }

      if (event.type === "compacted") {
        isCompactingRef.current = false;
        toast.success("Conversation compacted", {
          id: `auto-compact-${chatId}`,
        });
        const epoch = getHydrationEpoch();
        try {
          const res = await getChat(chatId);
          if (getHydrationEpoch() !== epoch) return;
          if (res.ok && res.value) {
            useAppStore.getState().upsertChat(buildChatFromRows(res.value));
          }
        } catch (err) {
          if (getHydrationEpoch() !== epoch) return;
          if (!isAccessOrNotFoundError(err)) {
            log.error("Failed to refetch chat after compaction", {
              error: err,
            });
          }
        }
        return;
      }

      if (event.type === "finish") {
        if (isCompactingRef.current) {
          isCompactingRef.current = false;
          toast.dismiss(`auto-compact-${chatId}`);
        }
        streamRefs.awaitingApprovalRef.current = false;
        streamRefs.lastChunkTimeRef.current = 0;
        if (streamRefs.rejoinedRef.current) {
          await handleRejoinFinish();
        } else {
          handleStandardFinish(event);
        }
        clearInflightState(chatId);
        resetStreamingState();
        return;
      }

      if (event.type === "error") {
        if (isCompactingRef.current) {
          isCompactingRef.current = false;
          toast.dismiss(`auto-compact-${chatId}`);
        }
        streamRefs.awaitingApprovalRef.current = false;
        streamRefs.lastChunkTimeRef.current = 0;
        clearInflightState(chatId);
        const failure = parseStreamError(event, "Failed to generate response");
        if (!handleApiError(failure)) {
          toast.error(failure.message);
        }
        resetStreamingState();
        return;
      }

      if (event.type === "tool-approval-required") {
        streamRefs.awaitingApprovalRef.current = true;
        streamRefs.lastChunkTimeRef.current = Date.now();
        streamSetters.setPendingApprovals?.(event.approvals);
        streamSetters.setApprovalsDisabled?.(false);
        return;
      }

      streamRefs.awaitingApprovalRef.current = false;

      if (
        streamRefs.rejoinedRef.current &&
        streamRefs.accumulatedTextRef.current === "" &&
        streamRefs.accumulatedReasoningRef.current === "" &&
        streamRefs.activeToolCallsRef.current.length === 0
      ) {
        restoreCachedStreamState(chatId, streamRefs, streamSetters);
      }

      applyStreamDelta(
        event,
        {
          lastChunkTimeRef: streamRefs.lastChunkTimeRef,
          assistantMessageIdRef: streamRefs.assistantMessageIdRef,
          accumulatedTextRef: streamRefs.accumulatedTextRef,
          accumulatedReasoningRef: streamRefs.accumulatedReasoningRef,
          activeToolCallsRef: streamRefs.activeToolCallsRef,
        },
        streamSetters,
      );

      saveInflightState(chatId, {
        text: streamRefs.accumulatedTextRef.current,
        reasoning: streamRefs.accumulatedReasoningRef.current,
        toolCalls: streamRefs.activeToolCallsRef.current,
        assistantMessageId: streamRefs.assistantMessageIdRef.current,
      });
    },
    [
      chatId,
      handleRejoinFinish,
      handleStandardFinish,
      handleApiError,
      resetStreamingState,
      streamRefs,
      streamSetters,
    ],
  );

  return { handleStreamEvent };
}
