"use client";

import {
  AlertCircle,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getChat } from "@/actions/chats/get-chat";
import {
  createWorkflowChat,
  getOrCreateWorkflowChat,
} from "@/actions/workflows/get-or-create-workflow-chat";
import { ChatInput } from "@/components/chat/chat-input";
import { MessageThread } from "@/components/chat/message-thread";
import { StreamingSection } from "@/components/chat/streaming-section";
import { ToolApprovalDialog } from "@/components/chat/tool-approval-dialog";
import { resolveThread } from "@/components/chat/use-chat-initial-state";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { WorkflowChatHistoryDialog } from "@/components/workflows/editor/workflow-chat-history-dialog";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { useStreamResponse } from "@/hooks/chat/use-stream-response";
import { useApiError } from "@/hooks/use-api-error";
import { useUserModels } from "@/hooks/use-user-models";
import { findParkedPendingApprovals } from "@/lib/chat/find-parked-pending-approvals";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";
import type { ChatInputProps } from "@/types/components/chat/chat-input";
import type { WorkflowBuilderChatProps } from "@/types/components/workflows/editor/workflow-builder-chat";

const EXCLUDED_WORKFLOW_BUILDER_TOOLS = [
  INTERNAL_TOOL_IDS.MANAGE_ARTIFACT,
  INTERNAL_TOOL_IDS.INTERACTIVE_UI,
] as const;

const CHAT_ID_PARSER = parseAsString.withOptions({
  shallow: true,
  history: "replace",
});

/**
 * Checks whether any message in the builder chat contains a successful workflow mutation tool result.
 */
function hasSuccessfulWorkflowMutation(
  toolResults?: readonly {
    toolName?: string;
    result?: unknown;
    status?: string;
  }[],
): boolean {
  if (!Array.isArray(toolResults)) return false;
  return toolResults.some((item) => {
    if (item.toolName !== "manage_workflow") return false;
    if (item.status === "error") return false;
    const res = item.result;
    if (
      res &&
      typeof res === "object" &&
      "error" in res &&
      (res as { error?: unknown }).error
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Empty state displayed in the builder chat before a new workflow draft is created.
 */
function WorkflowBuilderNewDraftState(props: {
  isCreatingDraft: boolean;
  onCreateDraftClick: () => void;
}) {
  const { isCreatingDraft, onCreateDraftClick } = props;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Sparkles className="text-muted-foreground h-8 w-8" />
      <div className="space-y-1">
        <p className="text-sm font-medium">AI Workflow Builder</p>
        <p className="text-muted-foreground text-xs">
          Save this draft first to build and edit nodes with AI.
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        disabled={isCreatingDraft}
        onClick={onCreateDraftClick}
      >
        {isCreatingDraft && (
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
        )}
        {isCreatingDraft
          ? "Creating Draft..."
          : "Create Draft & Start AI Builder"}
      </Button>
    </div>
  );
}

/**
 * Header bar shown at the top of the workflow builder chat panel.
 */
function WorkflowBuilderHeader(props: {
  isStreaming: boolean;
  isResetting: boolean;
  onOpenHistory: () => void;
  onNewChat: () => void;
}) {
  const { isStreaming, isResetting, onOpenHistory, onNewChat } = props;
  return (
    <div className="flex items-center justify-between border-b px-3 py-2">
      <span className="text-xs font-medium">AI Workflow Builder</span>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          disabled={isStreaming}
          onClick={onOpenHistory}
        >
          <History className="h-3 w-3" />
          History
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          disabled={isResetting || isStreaming}
          onClick={onNewChat}
        >
          <RotateCcw className="h-3 w-3" />
          New chat
        </Button>
      </div>
    </div>
  );
}

/**
 * Scoped AI Builder side chat for creating and editing the open workflow.
 * Reuses MessageThread, StreamingSection, ToolApprovalDialog, and ChatInput.
 */
export function WorkflowBuilderChat({
  workflowId,
  isNew = false,
  onCreateDraft,
  onBeforeSend,
  onWorkflowMutated,
}: WorkflowBuilderChatProps) {
  const { handleApiError } = useApiError();
  const [urlChatId, setUrlChatId] = useQueryState("chatId", CHAT_ID_PARSER);
  // Read via refs inside the load effect so updating ?chatId doesn't trigger a redundant refetch loop.
  const urlChatIdRef = useRef(urlChatId);
  urlChatIdRef.current = urlChatId;
  const setUrlChatIdRef = useRef(setUrlChatId);
  setUrlChatIdRef.current = setUrlChatId;
  const [chatId, setChatId] = useState<string | null>(null);
  const [isCreatingDraft, setIsCreatingDraft] = useState(false);
  const creatingDraftRef = useRef(false);
  const storeChat = useAppStore((s) => (chatId ? s.chats[chatId] : undefined));
  const builderModelByChatId = useWorkflowEditorStore(
    (s) => s.builderModelByChatId,
  );
  const setBuilderModelId = useWorkflowEditorStore((s) => s.setBuilderModelId);
  const [isLoadingChat, setIsLoadingChat] = useState(!isNew);
  const [isResetting, setIsResetting] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const selectedModelId = chatId ? builderModelByChatId[chatId] : undefined;
  const { models } = useUserModels("chat");
  const selectedModel = selectedModelId
    ? models.find(
        (m) => m.id === selectedModelId || m.modelId === selectedModelId,
      )
    : undefined;
  const isNonToolModel = selectedModel?.capTools === false;

  const loadChatSession = useCallback(
    async (id: string) => {
      const epoch = getHydrationEpoch();
      const res = await getChat(id);
      if (getHydrationEpoch() !== epoch) return;
      if (!res.ok) {
        handleApiError(res.error, "Failed to load workflow builder chat");
        return;
      }
      useAppStore.getState().upsertChat(buildChatFromRows(res.value));
    },
    [handleApiError],
  );

  useEffect(() => {
    if (isNew) {
      setIsLoadingChat(false);
      return;
    }

    let cancelled = false;
    setIsLoadingChat(true);

    const resolveInitialChat = async () => {
      const candidateChatId = urlChatIdRef.current;
      if (candidateChatId) {
        const epoch = getHydrationEpoch();
        const chatRes = await getChat(candidateChatId);
        if (cancelled) return;
        if (chatRes.ok && chatRes.value.workflowId === workflowId) {
          setChatId(chatRes.value.id);
          if (getHydrationEpoch() === epoch) {
            useAppStore.getState().upsertChat(buildChatFromRows(chatRes.value));
          }
          return;
        }
      }

      const res = await getOrCreateWorkflowChat(workflowId);
      if (cancelled) return;
      if (!res.ok) {
        handleApiError(res.error, "Failed to load workflow builder chat");
        return;
      }
      setChatId(res.value.id);
      void setUrlChatIdRef.current(res.value.id);
      await loadChatSession(res.value.id);
    };

    resolveInitialChat()
      .catch((err) => {
        if (!cancelled) {
          handleApiError(err, "Failed to load workflow builder chat");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingChat(false);
      });

    return () => {
      cancelled = true;
    };
    // only reload when workflowId or isNew changes
  }, [workflowId, isNew, loadChatSession, handleApiError]);

  const {
    isLoading: isStreaming,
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
  } = useStreamResponse(chatId ?? "", {
    onDone: (_content, toolResults) => {
      if (hasSuccessfulWorkflowMutation(toolResults)) {
        void onWorkflowMutated?.();
      }
    },
  });

  const handleNewChat = async () => {
    setIsResetting(true);
    try {
      const res = await createWorkflowChat(workflowId);
      if (!res.ok) {
        handleApiError(res.error, "Failed to create builder chat");
        return;
      }
      setChatId(res.value.id);
      void setUrlChatId(res.value.id);
      await loadChatSession(res.value.id);
    } finally {
      setIsResetting(false);
    }
  };

  const handleSelectHistoryChat = async (selectedChatId: string) => {
    if (selectedChatId === chatId) return;
    setChatId(selectedChatId);
    void setUrlChatId(selectedChatId);
    await loadChatSession(selectedChatId);
  };

  const handleSelectionsChange = useCallback(
    (selections: { modelId: string }) => {
      if (chatId && selections.modelId) {
        setBuilderModelId(chatId, selections.modelId);
      }
    },
    [chatId, setBuilderModelId],
  );

  const handleSend: ChatInputProps["onSend"] = async (
    content,
    attachments,
    model,
    selectedServerIds,
    selectedTools,
    selectedPromptId,
    selectedAssistantId,
    selectedKnowledgebases,
    selectedSkillIds,
    subagentsEnabled,
    subagentModelId,
    reasoningEffort,
    subagentIds,
    approvalMode,
  ) => {
    if (!chatId) return false;
    if (onBeforeSend) {
      const okToSend = await onBeforeSend();
      if (!okToSend) return false;
    }

    return await streamResponse(
      crypto.randomUUID(),
      content,
      storeChat?.currentLeafId ?? null,
      attachments,
      model,
      selectedServerIds,
      selectedTools,
      selectedPromptId,
      selectedAssistantId,
      selectedKnowledgebases,
      selectedSkillIds,
      subagentsEnabled,
      subagentModelId,
      reasoningEffort,
      subagentIds,
      approvalMode,
    );
  };

  const handleCreateDraftClick = async () => {
    if (!onCreateDraft || creatingDraftRef.current) return;
    creatingDraftRef.current = true;
    setIsCreatingDraft(true);
    try {
      await onCreateDraft();
    } finally {
      creatingDraftRef.current = false;
      setIsCreatingDraft(false);
    }
  };

  const thread = useMemo(
    () => resolveThread(storeChat?.messages, storeChat?.currentLeafId),
    [storeChat?.messages, storeChat?.currentLeafId],
  );

  const parkedPending = useMemo(
    () => findParkedPendingApprovals(thread),
    [thread],
  );

  if (isNew) {
    return (
      <WorkflowBuilderNewDraftState
        isCreatingDraft={isCreatingDraft}
        onCreateDraftClick={() => void handleCreateDraftClick()}
      />
    );
  }

  if (isLoadingChat || !chatId) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-xs">
        Loading builder chat...
      </div>
    );
  }

  const effectivePendingApprovals =
    pendingApprovals.length > 0
      ? pendingApprovals
      : (parkedPending?.approvals ?? []);
  const effectiveApprovalMessageId =
    pendingApprovals.length > 0
      ? (assistantMessageId ?? parkedPending?.messageId ?? null)
      : (parkedPending?.messageId ?? null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <WorkflowBuilderHeader
        isStreaming={isStreaming}
        isResetting={isResetting}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onNewChat={handleNewChat}
      />

      <WorkflowChatHistoryDialog
        isOpen={isHistoryOpen}
        onOpenChange={setIsHistoryOpen}
        workflowId={workflowId}
        activeChatId={chatId}
        onSelectChat={(selectedId) => {
          void handleSelectHistoryChat(selectedId);
        }}
      />

      <ScrollArea className="min-h-0 flex-1 px-3 py-2">
        {storeChat && <MessageThread thread={thread} chat={storeChat} />}
        <StreamingSection
          isLoading={isStreaming}
          streamingContent={streamingContent}
          streamingReasoning={streamingReasoning}
          isStreamingReasoning={isStreamingReasoning}
          activeToolCalls={activeToolCalls}
          streamingCitations={[]}
          chatId={chatId}
          assistantMessageId={assistantMessageId}
        />
      </ScrollArea>

      <ToolApprovalDialog
        pendingApprovals={effectivePendingApprovals}
        onSubmit={(decisions) => {
          if (effectiveApprovalMessageId) {
            void submitToolApprovals(effectiveApprovalMessageId, decisions);
          }
        }}
        disabled={Boolean(approvalsDisabled)}
      />

      {isNonToolModel && (
        <div
          role="status"
          className="mx-2 mb-1 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>
            Selected model does not support tool calling. Choose a tool-capable
            model to edit the workflow.
          </span>
        </div>
      )}

      <div className="border-t p-2">
        <ChatInput
          key={chatId}
          chatId={chatId}
          initialModelId={selectedModelId}
          isLoading={isStreaming}
          onStop={stopStream}
          onSend={handleSend}
          onSelectionsChange={handleSelectionsChange}
          servers={[]}
          excludedInternalToolIds={EXCLUDED_WORKFLOW_BUILDER_TOOLS}
        />
      </div>
    </div>
  );
}
