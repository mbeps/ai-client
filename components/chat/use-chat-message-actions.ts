import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import type { useStreamResponse } from "@/hooks/chat/use-stream-response";
import { extractCitations } from "@/lib/chat/extract-citations";
import { resolveRegeneratePayload } from "@/lib/chat/extract-regenerate-payload";
import { getDeepestLeaf } from "@/lib/chat/get-deepest-leaf";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Attachment } from "@/types/attachment/attachment";
import type { Chat } from "@/types/chat/chat";
import type { ApprovalMode } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Performs scroll element to bottom.
 *
 * @param container - Target container
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function scrollElementToBottom(container: HTMLElement | null): void {
  if (!container) return;
  const viewport = container.querySelector("[data-radix-scroll-area-viewport]");
  if (viewport) {
    viewport.scrollTop = viewport.scrollHeight;
  } else {
    container.scrollTop = container.scrollHeight;
  }
}

/**
 * Performs clear msg query param from url.
 *
 * @returns The resolved result
 * @author Maruf Bepary
 */
function clearMsgQueryParamFromUrl(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("msg")) return;
  url.searchParams.delete("msg");
  window.history.replaceState({}, "", url.pathname + (url.search || ""));
}

/**
 * Performs navigate to sibling leaf.
 *
 * @param chat - Target chat
 * @param chatId - Chat session identifier
 * @param siblingId - Target sibling id
 * @param setCurrentLeafDb - Target set current leaf db
 * @returns The resolved result
 * @author Maruf Bepary
 */
function navigateToSiblingLeaf(
  chat: Chat | undefined,
  chatId: string,
  siblingId: string,
  setCurrentLeafDb: (chatId: string, leafId: string) => void,
): void {
  if (!chat) return;
  setCurrentLeafDb(chatId, getDeepestLeaf(chat.messages, siblingId));
}

/**
 * Represents stream response fn.
 *
 * @author Maruf Bepary
 */
type StreamResponseFn = ReturnType<typeof useStreamResponse>["streamResponse"];

/**
 * Represents use chat message actions params.
 *
 * @author Maruf Bepary
 */
interface UseChatMessageActionsParams {
  chatId: string;
  chat?: Chat;
  isStreaming?: boolean;
  streamResponse: StreamResponseFn;
  deleteMessageDb: (chatId: string, id: string) => Promise<void> | void;
  setCurrentLeafDb: (chatId: string, leafId: string) => void;
  ensureChatId?: (
    content: string,
    selectedKbIds: string[],
    selectedPromptId?: string | string[],
    hasAttachments?: boolean,
  ) => Promise<string | null>;
}

/**
 * Custom hook that provides use chat message actions functionality.
 *
 * @param props - Target props
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useChatMessageActions({
  chatId,
  chat,
  isStreaming = false,
  streamResponse,
  deleteMessageDb,
  setCurrentLeafDb,
  ensureChatId,
}: UseChatMessageActionsParams) {
  const handleSend = useCallback(
    async (
      content: string,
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
    ): Promise<boolean> => {
      let targetChatId = chatId;
      if (!targetChatId && ensureChatId) {
        const resolved = await ensureChatId(
          content,
          selectedKbIds,
          selectedPromptId,
          attachments.length > 0,
        );
        if (!resolved) return false;
        targetChatId = resolved;
      }

      const overrideChatId = !chatId && targetChatId ? targetChatId : undefined;

      const sent = await streamResponse(
        crypto.randomUUID(),
        content,
        chat?.currentLeafId || null,
        attachments,
        model,
        selectedServerIds,
        selectedTools,
        selectedPromptId,
        selectedAssistantId,
        selectedKbIds,
        selectedSkillIds,
        subagentsEnabled,
        subagentModelId,
        reasoningEffort,
        subagentIds,
        approvalMode,
        ...(overrideChatId ? [overrideChatId] : []),
      );
      return sent !== false;
    },
    [chat?.currentLeafId, chatId, ensureChatId, streamResponse],
  );

  const handleEdit = useCallback(
    async (
      id: string,
      newContent: string,
      attachments: Attachment[],
      model: string,
      serverIds: string[],
      toolIds: string[],
      promptId?: string | string[],
      assistantId?: string,
      selectedKbIds?: string[],
      selectedSkillIds?: string[],
      subagentsEnabled?: boolean,
      subagentModelId?: string,
      reasoningEffort?: ReasoningEffort,
      subagentIds?: string[],
      approvalMode?: ApprovalMode,
    ) => {
      if (isStreaming) return;
      const msg = chat?.messages[id];
      if (!msg) return;
      await streamResponse(
        crypto.randomUUID(),
        newContent,
        msg.parentId,
        attachments,
        model,
        serverIds,
        toolIds,
        promptId,
        assistantId,
        selectedKbIds,
        selectedSkillIds,
        subagentsEnabled,
        subagentModelId,
        reasoningEffort,
        subagentIds,
        approvalMode,
      );
    },
    [chat, isStreaming, streamResponse],
  );

  const handleRegenerate = useCallback(
    async (id: string) => {
      if (isStreaming) return;
      const data = resolveRegeneratePayload(chat, id);
      if (!data) return;
      const { parentMsg, payload } = data;

      await streamResponse(
        crypto.randomUUID(),
        payload.userContent,
        parentMsg.parentId,
        parentMsg.attachments,
        payload.model,
        payload.serverIds,
        payload.toolIds,
        payload.promptIds,
        payload.assistantId,
        payload.selectedKbIds,
        payload.selectedSkillIds,
        payload.subagentsEnabled,
        payload.subagentModelId,
        payload.reasoningEffort,
        payload.subagentIds,
        payload.approvalMode,
      );
    },
    [chat, isStreaming, streamResponse],
  );

  const handleDelete = useCallback(
    (id: string) => {
      if (isStreaming) return;
      void Promise.resolve(deleteMessageDb(chatId, id)).catch((error) => {
        toast.error(
          error instanceof Error && error.message
            ? error.message
            : "Failed to delete message",
        );
      });
    },
    [chatId, deleteMessageDb, isStreaming],
  );

  const handleNavigateBranch = useCallback(
    (siblingId: string) => {
      if (isStreaming) return;
      navigateToSiblingLeaf(chat, chatId, siblingId, setCurrentLeafDb);
    },
    [chatId, chat, isStreaming, setCurrentLeafDb],
  );

  return {
    handleSend,
    handleEdit,
    handleRegenerate,
    handleDelete,
    handleNavigateBranch,
  };
}

/**
 * Automatically sends an initial message once when a newly created chat mounts with empty history.
 * Forwards resolved entity skills, subagent enablement, and active agent/assistant IDs so
 * the first turn executes with the full orchestrator configuration.
 *
 * @param chat - Target chat
 * @param initialMessage - Target initial message
 * @param onInitialMessageSent - Target on initial message sent
 * @param handleSend - Target handle send
 * @param initialModelId - Target initial model id
 * @param initialServerIds - Target initial server ids
 * @param initialSelectedTools - Target initial selected tools
 * @param initialKbIds - Target initial kb ids
 * @param initialSkillIds - Target initial skill ids
 * @param initialSubagentsEnabled - Target initial subagents enabled flag
 * @param initialSubagentModelId - Target initial subagent model id
 * @author Maruf Bepary
 */
export function useInitialChatAutoSend(
  chat: Chat | undefined,
  initialMessage: string | undefined,
  onInitialMessageSent: (() => void) | undefined,
  handleSend: (
    content: string,
    attachments?: Attachment[],
    model?: string,
    serverIds?: string[],
    toolIds?: string[],
    promptId?: string | string[],
    assistantId?: string,
    kbIds?: string[],
    skillIds?: string[],
    subagentsEnabled?: boolean,
    subagentModelId?: string,
    reasoningEffort?: ReasoningEffort,
    subagentIds?: string[],
    approvalMode?: ApprovalMode,
  ) => void,
  initialModelId: string | undefined,
  initialServerIds: string[],
  initialSelectedTools: string[],
  initialKbIds: string[],
  initialSkillIds?: string[],
  initialSubagentsEnabled?: boolean,
  initialSubagentModelId?: string,
  initialSubagentIds?: string[],
  isReady = true,
  initialReasoningEffort?: ReasoningEffort,
  initialApprovalMode?: ApprovalMode,
) {
  const sentInitial = useRef(false);

  useEffect(() => {
    if (!initialMessage || !chat || !isReady || sentInitial.current) return;
    sentInitial.current = true;
    onInitialMessageSent?.();
    clearMsgQueryParamFromUrl();

    if (Object.keys(chat.messages).length > 0) return;

    handleSend(
      initialMessage,
      [],
      initialModelId ?? "",
      initialServerIds,
      initialSelectedTools,
      undefined,
      chat.agentId ?? chat.assistantId ?? undefined,
      initialKbIds,
      initialSkillIds ?? [],
      initialSubagentsEnabled,
      initialSubagentModelId,
      initialReasoningEffort,
      initialSubagentIds,
      initialApprovalMode,
    );
  }, [
    chat,
    initialMessage,
    handleSend,
    onInitialMessageSent,
    initialModelId,
    initialServerIds,
    initialSelectedTools,
    initialKbIds,
    initialSkillIds,
    initialSubagentsEnabled,
    initialSubagentModelId,
    initialSubagentIds,
    isReady,
    initialReasoningEffort,
    initialApprovalMode,
  ]);
}

/**
 * Extracts active streaming citations.
 *
 * @param activeToolCalls - Target active tool calls
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function extractActiveStreamingCitations(
  activeToolCalls: ToolCallState[],
) {
  if (activeToolCalls.length === 0) return [];
  const completedSearchToolResults = activeToolCalls
    .filter(
      (tc) =>
        tc.status === "complete" &&
        tc.toolName === "search_knowledge_base" &&
        tc.result,
    )
    .map((tc) => ({
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      result: tc.result,
    }));

  return extractCitations(completedSearchToolResults);
}
