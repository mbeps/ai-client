import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { isChatGenerating } from "@/actions/chats/is-chat-generating";
import {
  clearInflightState,
  flushInflightState,
  restoreCachedStreamState,
} from "@/hooks/chat/stream/use-stream-inflight-state";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";
import type {
  CachedStreamStateSetters,
  PendingRefState,
  StreamRefsObject,
} from "@/types/hooks/chat/stream/use-stream-types";
import type { Message } from "@/types/message/message";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Accesses chat slice actions and selectors from global AppStore.
 *
 * @param chatId - Active chat ID
 * @returns Store message actions and current chat object
 * @author Maruf Bepary
 */
export function useStreamStore(chatId: string) {
  const addMessage = useAppStore((state) => state.addMessage);
  const upsertChat = useAppStore((state) => state.upsertChat);
  const updateMessageAttachments = useAppStore(
    (state) => state.updateMessageAttachments,
  );
  const currentChat = useAppStore((state) =>
    chatId ? state.chats?.[chatId] : undefined,
  );
  return { addMessage, upsertChat, updateMessageAttachments, currentChat };
}

/**
 * Encapsulates reactive streaming state (text, reasoning, tool calls, IDs, errors).
 *
 * @author Maruf Bepary
 */
export function useStreamState() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string | null>(null);
  const [streamingReasoning, setStreamingReasoning] = useState<string | null>(
    null,
  );
  const [activeToolCalls, setActiveToolCalls] = useState<ToolCallState[]>([]);
  const [assistantMessageId, setAssistantMessageId] = useState<string | null>(
    null,
  );
  const [chatNotFound, setChatNotFound] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>(
    [],
  );
  const [approvalsDisabled, setApprovalsDisabled] = useState(false);

  const resetStreamingState = useCallback(() => {
    setIsStreaming(false);
    setStreamingContent(null);
    setStreamingReasoning(null);
    setActiveToolCalls([]);
    setAssistantMessageId(null);
    setPendingApprovals([]);
    setApprovalsDisabled(false);
  }, []);

  const streamSetters = useMemo(
    () => ({
      setAssistantMessageId,
      setStreamingContent,
      setStreamingReasoning,
      setActiveToolCalls,
      setIsStreaming,
      setPendingApprovals,
      setApprovalsDisabled,
    }),
    [],
  );

  return {
    isStreaming,
    setIsStreaming,
    streamingContent,
    setStreamingContent,
    streamingReasoning,
    setStreamingReasoning,
    activeToolCalls,
    setActiveToolCalls,
    assistantMessageId,
    setAssistantMessageId,
    chatNotFound,
    setChatNotFound,
    pendingApprovals,
    setPendingApprovals,
    approvalsDisabled,
    setApprovalsDisabled,
    resetStreamingState,
    streamSetters,
  };
}

/**
 * Resets all mutable per-stream refs to clean defaults (preserving checkedChatIdRef).
 *
 * @param refs - Mutable stream refs bundle
 * @author Maruf Bepary
 */
export function resetStreamRefs(refs: StreamRefsObject): void {
  refs.pendingRef.current = {
    userMessageId: null,
    model: "",
    startTime: 0,
  };
  refs.lastChunkTimeRef.current = 0;
  refs.accumulatedTextRef.current = "";
  refs.accumulatedReasoningRef.current = "";
  refs.assistantMessageIdRef.current = null;
  refs.activeToolCallsRef.current = [];
  refs.stoppedRef.current = false;
  refs.rejoinedRef.current = false;
  refs.awaitingApprovalRef.current = false;
}

/**
 * Manages mutable refs holding fast-updating stream values without causing rerenders.
 *
 * @author Maruf Bepary
 */
export function useStreamRefs(): StreamRefsObject {
  const pendingRef = useRef<PendingRefState>({
    userMessageId: null,
    model: "",
    startTime: 0,
  });
  const lastChunkTimeRef = useRef(0);
  const accumulatedTextRef = useRef("");
  const accumulatedReasoningRef = useRef("");
  const assistantMessageIdRef = useRef<string | null>(null);
  const activeToolCallsRef = useRef<ToolCallState[]>([]);
  const stoppedRef = useRef(false);
  const rejoinedRef = useRef(false);
  const checkedChatIdRef = useRef<string | null>(null);
  const awaitingApprovalRef = useRef(false);

  return useMemo(
    () => ({
      pendingRef,
      lastChunkTimeRef,
      accumulatedTextRef,
      accumulatedReasoningRef,
      assistantMessageIdRef,
      activeToolCallsRef,
      stoppedRef,
      rejoinedRef,
      checkedChatIdRef,
      awaitingApprovalRef,
    }),
    [],
  );
}

/**
 * Checks if the chat is actively generating on the server upon component mount.
 *
 * @param params - Mount check parameters including chat ID, leaf message ID, refs, and setters
 * @author Maruf Bepary
 */
async function executeMountRejoinCheck(params: {
  chatId: string;
  userMessageId: string | null;
  assistantMessageId: string | null;
  refs: StreamRefsObject;
  setters: CachedStreamStateSetters & { setIsStreaming: (is: boolean) => void };
  syncFromDb: () => Promise<boolean>;
  isCancelled: () => boolean;
  epoch: number;
}) {
  try {
    const res = await isChatGenerating(params.chatId);
    if (params.isCancelled() || getHydrationEpoch() !== params.epoch) return;
    if (!res.ok) {
      const code = res.error.code;
      if (
        code === ERROR_CODE.UNAUTHORIZED ||
        code === ERROR_CODE.FORBIDDEN ||
        code === ERROR_CODE.NOT_FOUND
      ) {
        clearInflightState(params.chatId);
        return;
      }
      await params.syncFromDb();
      if (!params.isCancelled() && getHydrationEpoch() === params.epoch) {
        toast.error(
          "Could not confirm generation status. Refresh to try again.",
        );
      }
      return;
    }
    if (res.value) {
      params.refs.rejoinedRef.current = true;
      params.refs.pendingRef.current = {
        userMessageId: params.userMessageId,
        model: "",
        startTime: Date.now(),
      };
      params.refs.lastChunkTimeRef.current = Date.now();
      if (params.assistantMessageId) {
        params.refs.assistantMessageIdRef.current = params.assistantMessageId;
        params.setters.setAssistantMessageId(params.assistantMessageId);
      }

      restoreCachedStreamState(params.chatId, params.refs, params.setters);
      params.setters.setIsStreaming(true);
    } else {
      clearInflightState(params.chatId);
      await params.syncFromDb();
    }
  } catch {}
}

/**
 * Effect checking whether an uncompleted user turn is still generating on page load / navigation.
 *
 * @param chatId - Active chat identifier
 * @param currentChat - Chat object from local store
 * @param activeLeaf - Latest message node in active thread
 * @param isStreaming - Flag indicating active streaming
 * @param syncFromDb - Function to sync chat from database
 * @param refs - Mutable stream refs bundle
 * @param setters - Stream state setters
 * @author Maruf Bepary
 */
export function useStreamMountRejoin(
  chatId: string,
  currentChat: Chat | undefined,
  activeLeaf: Message | undefined,
  isStreaming: boolean,
  syncFromDb: () => Promise<boolean>,
  refs: StreamRefsObject,
  setters: CachedStreamStateSetters & { setIsStreaming: (is: boolean) => void },
) {
  useEffect(() => {
    if (!chatId) return;
    if (refs.checkedChatIdRef.current === chatId) return;
    if (isStreaming || refs.pendingRef.current.userMessageId !== null) return;
    if (!currentChat) return;

    const isInProgressAssistantLeaf =
      activeLeaf?.role === "assistant" &&
      Boolean(activeLeaf.metadata) &&
      parseMessageMetadata(activeLeaf.metadata).finishReason === null;

    if (activeLeaf?.role !== "user" && !isInProgressAssistantLeaf) {
      refs.checkedChatIdRef.current = chatId;
      return;
    }

    refs.checkedChatIdRef.current = chatId;
    const userMessageId =
      activeLeaf.role === "assistant"
        ? (activeLeaf.parentId ?? null)
        : activeLeaf.id;
    const assistantMessageId =
      activeLeaf.role === "assistant" ? activeLeaf.id : null;

    let cancelled = false;
    const epoch = getHydrationEpoch();

    void executeMountRejoinCheck({
      chatId,
      userMessageId,
      assistantMessageId,
      refs,
      setters,
      syncFromDb,
      isCancelled: () => cancelled,
      epoch,
    });

    return () => {
      cancelled = true;
      flushInflightState(chatId);
    };
  }, [chatId, currentChat, activeLeaf, isStreaming, syncFromDb, refs, setters]);
}
