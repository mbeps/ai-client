"use client";

import { Loader2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentBar } from "@/components/chat/agent-bar";
import { ArtifactPanel } from "@/components/chat/artifact-panel";
import { CanvasReopenButton } from "@/components/chat/canvas-reopen-button";
import { ChatFilesPanel } from "@/components/chat/chat-files-panel";
import { ChatInput } from "@/components/chat/chat-input";
import { ForkOriginBar } from "@/components/chat/fork-origin-bar";
import { ForksPanel } from "@/components/chat/forks-panel";
import { GenerativeUIProvider } from "@/components/chat/generative-ui/generative-ui-context";
import { SubagentTraceDetails } from "@/components/chat/message/subagent-trace-details";
import { MessageThread } from "@/components/chat/message-thread";
import { ScratchpadPanel } from "@/components/chat/scratchpad-panel";
import { StreamingSection } from "@/components/chat/streaming-section";
import { ToolApprovalDialog } from "@/components/chat/tool-approval-dialog";
import { useChatArtifactPanel } from "@/components/chat/use-chat-artifact-panel";
import { useChatForks } from "@/components/chat/use-chat-forks";
import {
  findAssistant,
  findProject,
  resolveActiveChat,
  resolveThread,
  useChatInitialSelections,
} from "@/components/chat/use-chat-initial-state";
import {
  extractActiveStreamingCitations,
  scrollElementToBottom,
  useChatMessageActions,
} from "@/components/chat/use-chat-message-actions";
import { useLazyChatCreation } from "@/components/chat/use-lazy-chat-creation";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ROUTES } from "@/config/routes";
import { useCompactChat } from "@/hooks/chat/use-compact-chat";
import { useStreamResponse } from "@/hooks/chat/use-stream-response";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { collectChatFiles } from "@/lib/chat/collect-chat-files";
import { extractServerIdsFromTools } from "@/lib/chat/extract-server-ids-from-tools";
import { extractSubagentOutputText } from "@/lib/chat/extract-subagent-output";
import { findParkedPendingApprovals } from "@/lib/chat/find-parked-pending-approvals";
import { getChatHref } from "@/lib/chat/get-chat-href";
import { parseSubagentResult } from "@/lib/chat/parse-subagent-parts";
import { can } from "@/lib/permissions/can";
import { hydratedResources } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import {
  NEW_CHAT_TOOLS_KEY,
  useChatToolsStore,
} from "@/lib/store/use-chat-tools-store";
import type { Chat } from "@/types/chat/chat";
import type { ChatComposerSelections } from "@/types/components/chat/chat-input";
import type { ChatFileItem } from "@/types/lib/chat/collect-chat-files";
import type { ApprovalDecision } from "@/types/tool/approval";

function useChatScrollToBottom() {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    scrollElementToBottom(scrollRef.current);
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [scrollToBottom]);

  return scrollRef;
}

/**
 * Represents chat uiprops.
 *
 * @author Maruf Bepary
 */
interface ChatUIProps {
  /** Unique identifier for the active chat session; omitted on `/` until first send. */
  chatId?: string;
  /** Pre-fetched chat data from server for immediate rendering before store hydration. */
  initialChat?: Chat;
  /** Whether the initialChat has been hydrated into the client store. */
  hasHydrated?: boolean;
  /** Optional empty-state content rendered when the thread has no messages yet. */
  emptyState?: React.ReactNode;
}

/**
 * Main chat interface component rendering messages, input, and artifacts.
 *
 * @param props - Configuration for the chat session ID and hydration state.
 * @returns Chat UI with ScrollArea, MessageThread, StreamingSection, ChatInput, and ArtifactPanel.
 * @author Maruf Bepary
 */
export function ChatUI({
  chatId: chatIdProp,
  initialChat,
  hasHydrated = false,
  emptyState,
}: ChatUIProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [createdChatId, setCreatedChatId] = useState<string | null>(null);
  const [isForking, setIsForking] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const isForkingRef = useRef(false);
  const [prevChatIdProp, setPrevChatIdProp] = useState(chatIdProp);
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (chatIdProp !== prevChatIdProp) {
    setPrevChatIdProp(chatIdProp);
    setCreatedChatId(null);
  }
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (!chatIdProp && pathname === ROUTES.HOME.path) {
      setCreatedChatId(null);
    }
  }

  const activeChatId = chatIdProp ?? createdChatId;
  const composerChatId = activeChatId ?? NEW_CHAT_TOOLS_KEY;
  const streamChatId = activeChatId ?? "";
  const storeKey = activeChatId ?? "";

  const storeChat = useAppStore((state) => state.chats[storeKey]);
  const createChatDb = useAppStore((state) => state.createChatDb);
  const forkChatDb = useAppStore((state) => state.forkChatDb);
  const duplicateChatDb = useAppStore((state) => state.duplicateChatDb);
  const deleteMessageDb = useAppStore((state) => state.deleteMessageDb);
  const deleteChatFileDb = useAppStore((state) => state.deleteChatFileDb);
  const setCurrentLeafDb = useAppStore((state) => state.setCurrentLeafDb);
  const setKnowledgebaseDb = useAppStore((state) => state.setKnowledgebaseDb);
  const mcpServers = useAppStore((state) => state.mcpServers);
  const agents = useAppStore((state) => state.agents);
  const userSettings = useAppStore((state) => state.userSettings);
  const projects = useAppStore((state) => state.projects);
  const updateMessageMetadataDb = useAppStore(
    (state) => state.updateMessageMetadataDb,
  );
  const chat = resolveActiveChat(storeChat, initialChat, storeKey, hasHydrated);
  const chatRole = chat?.access?.role ?? "owner";
  const isOwner = chatRole === "owner";
  const canUpdate = can(chatRole, "chat", "update");
  const isViewer = !can(chatRole, "chat", "use");

  useResourceHydration([
    "mcpServers",
    "publicMcpServers",
    "agents",
    "projects",
    "prompts",
    "skills",
    "userSettings",
    "memories",
  ]);

  const [hydrateMcpPrompts, setHydrateMcpPrompts] = useState(() =>
    hydratedResources.has("mcpPrompts"),
  );
  useEffect(() => {
    if (hydrateMcpPrompts) return;
    // ponytail: defer external MCP prompt discovery so it doesn't stall the initial Server Action queue.
    const timer = setTimeout(() => setHydrateMcpPrompts(true), 0);
    return () => clearTimeout(timer);
  }, [hydrateMcpPrompts]);
  useResourceHydration(hydrateMcpPrompts ? ["mcpPrompts"] : []);

  const currentAssistant = findAssistant(agents, chat?.agentId);
  const currentProject = findProject(projects, chat?.projectId);

  const thread = useMemo(
    () => resolveThread(chat?.messages, chat?.currentLeafId),
    [chat?.currentLeafId, chat?.messages],
  );

  const persistedTools = useChatToolsStore(
    (s) => s.toolsByChat[composerChatId],
  );
  const persistedApprovalMode = useChatToolsStore(
    (s) => s.approvalModeByChat[composerChatId],
  );

  const {
    initialModelId,
    initialSubagentsEnabled,
    initialSubagentModelId,
    initialSubagentIds,
    initialReasoningEffort,
    initialServerIds,
    initialSelectedTools,
    initialKbIds,
    initialSkillIds,
    initialApprovalMode,
  } = useChatInitialSelections(
    thread,
    currentProject,
    currentAssistant,
    userSettings,
    chat,
    mcpServers,
  );

  const effectiveInitialServerIds = useMemo(() => {
    if (persistedTools !== undefined) {
      return extractServerIdsFromTools(persistedTools);
    }
    return initialServerIds;
  }, [persistedTools, initialServerIds]);
  const effectiveInitialSelectedTools = useMemo(() => {
    if (persistedTools !== undefined) return persistedTools;
    return initialSelectedTools;
  }, [persistedTools, initialSelectedTools]);
  const effectiveInitialApprovalMode =
    persistedApprovalMode ?? initialApprovalMode;

  const allEnabledServers = useMemo(
    () => mcpServers.filter((s) => s.enabled),
    [mcpServers],
  );

  const {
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
  } = useStreamResponse(streamChatId);

  const streamingCitations = useMemo(
    () => extractActiveStreamingCitations(activeToolCalls),
    [activeToolCalls],
  );

  const {
    artifactIndex,
    setArtifactIndex,
    isArtifactOpen,
    setIsArtifactOpen,
    allArtifacts,
    activeArtifact,
    activeTab,
    openTabs,
    activeTabId,
    handleSelectTab,
    handleOpenArtifactTab,
    handleOpenForksTab,
    handleOpenFilesTab,
    handleOpenNewTab,
    handleOpenScratchpadTab,
    handleRefreshScratchpadFile,
    handleOpenSubagentTab,
    activeSubagentStep,
    activeSubagentToolCallId,
    handleCloseTab,
    handleToggleArtifact,
    handleUpdateArtifact,
    handleReopen,
  } = useChatArtifactPanel(
    streamChatId,
    chat,
    thread,
    activeToolCalls,
    streamingContent,
    updateMessageMetadataDb,
    assistantMessageId,
  );

  const isWorkflowChat = Boolean(chat?.workflowId);
  const chatFiles = useMemo(
    () => collectChatFiles(chat ? Object.values(chat.messages) : []),
    [chat],
  );
  const handleDeleteChatFile = useCallback(
    async (item: ChatFileItem) => {
      if (!activeChatId) return;
      const safeUrl =
        item.url && !item.url.startsWith("data:") ? item.url : undefined;
      const res = await deleteChatFileDb(activeChatId, {
        messageId: item.messageId,
        attachmentId: item.attachmentId,
        url: safeUrl,
      });
      if (!res) return;
      if (!res.ok) {
        toast.error(
          res.error?.message || "Failed to delete file. Please try again.",
        );
        return;
      }
      toast.success("File deleted.");
    },
    [activeChatId, deleteChatFileDb],
  );
  const {
    forks,
    isLoading: isForksLoading,
    error: forksError,
    refreshForks,
    forkCountByMessageId,
    parentFork,
  } = useChatForks(streamChatId, chat?.forkedFromChatId, isWorkflowChat);

  const handleForkMessage = useCallback(
    async (messageId: string) => {
      if (!activeChatId || isLoading || isForkingRef.current) return;
      isForkingRef.current = true;
      setIsForking(true);
      try {
        const res = await forkChatDb(activeChatId, messageId);
        if (res.ok) {
          toast.success("Chat forked");
          router.push(getChatHref(res.value));
        } else {
          toast.error(res.error.message || "Failed to fork chat");
        }
      } finally {
        isForkingRef.current = false;
        setIsForking(false);
      }
    },
    [activeChatId, forkChatDb, isLoading, router],
  );

  const handleDuplicateChat = useCallback(async () => {
    if (!activeChatId || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const res = await duplicateChatDb(activeChatId);
      if (res.ok) {
        toast.success("Chat duplicated");
        router.push(getChatHref(res.value));
      } else {
        toast.error(res.error.message || "Failed to duplicate chat");
      }
    } finally {
      setIsDuplicating(false);
    }
  }, [activeChatId, duplicateChatDb, isDuplicating, router]);

  const handleCloseArtifactPanel = useCallback(() => {
    setIsArtifactOpen(false);
  }, [setIsArtifactOpen]);

  const handleKbChange = useCallback(
    (kbIds: string[]) => {
      if (!activeChatId) return;
      setKnowledgebaseDb(activeChatId, kbIds[0] ?? null);
    },
    [activeChatId, setKnowledgebaseDb],
  );

  const ensureChatId = useLazyChatCreation({
    activeChatId,
    createChatDb,
    setKnowledgebaseDb,
    onChatCreated: setCreatedChatId,
  });

  const {
    handleSend,
    handleEdit,
    handleRegenerate,
    handleDelete,
    handleNavigateBranch,
  } = useChatMessageActions({
    chatId: streamChatId,
    chat,
    isStreaming: isLoading,
    streamResponse,
    deleteMessageDb,
    setCurrentLeafDb,
    ensureChatId,
  });

  const scrollRef = useChatScrollToBottom();
  const { isCompacting, handleCompact } = useCompactChat(streamChatId);

  const parkedPending = useMemo(
    () => findParkedPendingApprovals(thread),
    [thread],
  );

  const effectivePendingApprovals =
    pendingApprovals && pendingApprovals.length > 0
      ? pendingApprovals
      : (parkedPending?.approvals ?? []);
  const effectiveApprovalMessageId =
    pendingApprovals && pendingApprovals.length > 0
      ? (assistantMessageId ?? parkedPending?.messageId ?? null)
      : (parkedPending?.messageId ?? null);

  const handleSubmitApprovals = useCallback(
    async (decisions: ApprovalDecision[]): Promise<boolean> => {
      if (!effectiveApprovalMessageId || !submitToolApprovals) return false;
      return submitToolApprovals(effectiveApprovalMessageId, decisions);
    },
    [effectiveApprovalMessageId, submitToolApprovals],
  );

  const [composerSelectionsState, setComposerSelectionsState] = useState<{
    chatId: string;
    selections: ChatComposerSelections;
  } | null>(null);

  const handleComposerSelectionsChange = useCallback(
    (selections: ChatComposerSelections) => {
      setComposerSelectionsState({ chatId: composerChatId, selections });
    },
    [composerChatId],
  );

  const composerSelections =
    composerSelectionsState?.chatId === composerChatId
      ? composerSelectionsState.selections
      : null;

  const resolvedSelections = useMemo(
    () => ({
      modelId: composerSelections?.modelId ?? initialModelId,
      serverIds: composerSelections?.serverIds ?? effectiveInitialServerIds,
      selectedTools:
        composerSelections?.selectedTools ?? effectiveInitialSelectedTools,
      kbIds: composerSelections?.kbIds ?? initialKbIds,
      skillIds: composerSelections?.skillIds ?? initialSkillIds,
      subagentsEnabled:
        composerSelections?.subagentsEnabled ?? initialSubagentsEnabled,
      subagentModelId:
        composerSelections?.subagentModelId ?? initialSubagentModelId,
      reasoningEffort:
        composerSelections?.reasoningEffort ?? initialReasoningEffort,
      subagentIds: composerSelections?.subagentIds ?? initialSubagentIds,
      approvalMode:
        composerSelections?.approvalMode ?? effectiveInitialApprovalMode,
    }),
    [
      composerSelections,
      initialModelId,
      effectiveInitialServerIds,
      effectiveInitialSelectedTools,
      initialKbIds,
      initialSkillIds,
      initialSubagentsEnabled,
      initialSubagentModelId,
      initialReasoningEffort,
      initialSubagentIds,
      effectiveInitialApprovalMode,
    ],
  );

  const handleWidgetSend = useCallback(
    async (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed || isLoading) return;
      await handleSend(
        trimmed,
        [],
        resolvedSelections.modelId,
        resolvedSelections.serverIds,
        resolvedSelections.selectedTools,
        undefined,
        chat?.agentId ?? undefined,
        resolvedSelections.kbIds,
        resolvedSelections.skillIds,
        resolvedSelections.subagentsEnabled,
        resolvedSelections.subagentModelId,
        resolvedSelections.reasoningEffort,
        resolvedSelections.subagentIds,
        resolvedSelections.approvalMode,
      );
    },
    [isLoading, handleSend, resolvedSelections, chat?.agentId],
  );

  if (activeChatId && !chat) {
    return (
      <div className="flex h-full items-center justify-center">
        Chat not found.
      </div>
    );
  }

  const chatAssistantId = chat?.agentId;
  const activeArtifactId = activeArtifact?.id;
  const agentName = currentAssistant?.name;
  const combinedSystemPrompt =
    [currentProject?.globalPrompt, currentAssistant?.prompt]
      .filter(Boolean)
      .join("\n\n") || undefined;
  const canMentionAssistant = thread.length === 0 && !chatAssistantId;
  const canOpenForks = Boolean(activeChatId && !isWorkflowChat);
  const canOpenFiles = Boolean(activeChatId);
  const shouldShowReopenCluster =
    !isArtifactOpen &&
    (canOpenFiles || canOpenForks || allArtifacts.length > 0);

  return (
    <GenerativeUIProvider
      sendMessage={handleWidgetSend}
      isStreaming={isLoading}
    >
      <div className="relative flex h-full w-full overflow-hidden">
        <div className="relative flex h-full min-w-0 flex-1 flex-col">
          <AgentBar agentName={agentName} />
          {chat?.forkedFromChatId && !isWorkflowChat && (
            <ForkOriginBar
              parentFork={parentFork}
              onOpenForksTab={handleOpenForksTab}
            />
          )}

          <div className="relative flex min-h-0 flex-1 flex-col">
            {shouldShowReopenCluster && (
              <CanvasReopenButton onReopen={handleReopen} />
            )}

            <ScrollArea
              // Radix uses an intrinsic-width table wrapper; keep it block-level so narrow split panes wrap cleanly.
              className="min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]>div]:block!"
              ref={scrollRef}
            >
              <div className="px-4 py-6 md:px-8">
                <div className="mx-auto max-w-4xl space-y-6 pb-12">
                  {thread.length === 0 && !isLoading && emptyState}

                  {chat && (
                    <MessageThread
                      thread={thread}
                      chat={chat}
                      onEdit={isViewer ? undefined : handleEdit}
                      onDelete={canUpdate ? handleDelete : undefined}
                      onRegenerate={isViewer ? undefined : handleRegenerate}
                      onFork={canOpenForks ? handleForkMessage : undefined}
                      isForking={isForking}
                      isStreaming={isLoading}
                      forkCountByMessageId={forkCountByMessageId}
                      parentFork={parentFork}
                      onOpenForksTab={
                        canOpenForks ? handleOpenForksTab : undefined
                      }
                      onNavigateBranch={handleNavigateBranch}
                      onToggleArtifact={handleToggleArtifact}
                      onOpenScratchpad={handleOpenScratchpadTab}
                      onOpenSubagent={handleOpenSubagentTab}
                      activeSubagentToolCallId={activeSubagentToolCallId}
                      activeArtifactId={activeArtifactId}
                      isCanvasOpen={isArtifactOpen}
                      servers={allEnabledServers}
                    />
                  )}

                  <StreamingSection
                    isLoading={isLoading}
                    streamingContent={streamingContent}
                    streamingReasoning={streamingReasoning}
                    isStreamingReasoning={isStreamingReasoning}
                    activeToolCalls={activeToolCalls}
                    streamingCitations={streamingCitations}
                    onToggleArtifact={handleToggleArtifact}
                    onOpenScratchpad={handleOpenScratchpadTab}
                    onOpenSubagent={handleOpenSubagentTab}
                    activeSubagentToolCallId={activeSubagentToolCallId}
                    activeArtifactId={activeArtifactId}
                    isCanvasOpen={isArtifactOpen}
                    chatId={streamChatId}
                    assistantMessageId={assistantMessageId}
                    agentName={agentName}
                  />
                </div>
              </div>
            </ScrollArea>
          </div>

          <div className="bg-background/80 min-w-0 shrink-0 px-4 pb-2 backdrop-blur-sm md:px-8 md:pb-4">
            <div className="mx-auto max-w-4xl">
              {isCompacting && (
                <div className="mb-2 flex items-center justify-center">
                  <div className="bg-muted/70 text-muted-foreground border-border/60 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Compacting conversation...</span>
                  </div>
                </div>
              )}
              {isViewer ? (
                <div
                  role="status"
                  className="bg-muted/60 text-muted-foreground border-border/60 rounded-lg border px-4 py-3 text-center text-sm"
                >
                  View-only access — shared by{" "}
                  <span className="text-foreground font-medium">
                    {chat?.access?.ownerName}
                  </span>
                  . Duplicate this chat from the options menu to continue it.
                </div>
              ) : (
                <>
                  <ToolApprovalDialog
                    pendingApprovals={effectivePendingApprovals}
                    onSubmit={handleSubmitApprovals}
                    disabled={Boolean(approvalsDisabled)}
                  />
                  <ChatInput
                    key={chatIdProp ?? "draft"}
                    chatId={composerChatId}
                    onSend={handleSend}
                    onCompact={activeChatId ? handleCompact : undefined}
                    isCompacting={isCompacting}
                    isLoading={isLoading}
                    onStop={stopStream}
                    servers={allEnabledServers}
                    activeChatAssistantId={chatAssistantId}
                    systemPrompt={combinedSystemPrompt}
                    canMentionAssistant={canMentionAssistant}
                    initialSelectedServerIds={effectiveInitialServerIds}
                    initialSelectedTools={effectiveInitialSelectedTools}
                    initialSelectedKbs={initialKbIds}
                    initialSelectedSkillIds={initialSkillIds}
                    initialModelId={initialModelId}
                    initialSubagentsEnabled={initialSubagentsEnabled}
                    initialSubagentModelId={initialSubagentModelId}
                    initialSubagentIds={initialSubagentIds}
                    initialReasoningEffort={initialReasoningEffort}
                    initialApprovalMode={effectiveInitialApprovalMode}
                    onKnowledgebaseChange={
                      isOwner && activeChatId ? handleKbChange : undefined
                    }
                    onSelectionsChange={handleComposerSelectionsChange}
                    thread={thread}
                    projectId={chat?.projectId}
                    assistantId={chatAssistantId}
                    promptMode={
                      currentAssistant?.promptMode ?? currentProject?.promptMode
                    }
                    promptIds={
                      currentAssistant?.promptIds ?? currentProject?.promptIds
                    }
                    skillMode={
                      currentAssistant?.skillMode ?? currentProject?.skillMode
                    }
                    skillIds={
                      currentAssistant?.skillIds ?? currentProject?.skillIds
                    }
                  />
                </>
              )}
            </div>
          </div>
        </div>

        <ArtifactPanel
          isOpen={isArtifactOpen}
          artifact={activeArtifact}
          onClose={handleCloseArtifactPanel}
          artifacts={allArtifacts}
          currentIndex={artifactIndex}
          onNavigate={setArtifactIndex}
          onUpdate={handleUpdateArtifact}
          openTabs={openTabs}
          activeTabId={activeTabId}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onOpenArtifactTab={handleOpenArtifactTab}
          onOpenNewTab={handleOpenNewTab}
          canOpenForks={canOpenForks}
          forkCount={forks.length}
          onOpenForksTab={handleOpenForksTab}
          canOpenFiles={canOpenFiles}
          fileCount={chatFiles.totalCount}
          onOpenFilesTab={handleOpenFilesTab}
          filesPanel={
            canOpenFiles ? (
              <ChatFilesPanel
                summary={chatFiles}
                onDelete={handleDeleteChatFile}
              />
            ) : null
          }
          scratchpadPanel={
            activeTab?.kind === "scratchpad" ? (
              <ScratchpadPanel
                file={activeTab.file}
                onRefresh={() =>
                  handleRefreshScratchpadFile(
                    activeTab.file.id,
                    activeTab.messageId,
                    activeTab.chatId ?? streamChatId,
                  )
                }
              />
            ) : null
          }
          subagentPanel={
            activeTab?.kind === "subagent" ? (
              activeSubagentStep ? (
                <SubagentTraceDetails
                  taskBrief={activeSubagentStep.taskBrief}
                  inputData={activeSubagentStep.inputData}
                  result={activeSubagentStep.result}
                  parsed={parseSubagentResult(activeSubagentStep.result)}
                  outputText={extractSubagentOutputText(
                    activeSubagentStep.result,
                  )}
                  isRunning={activeSubagentStep.state === "running"}
                  canUseScratchpad={true}
                  messageId={activeTab.messageId}
                  chatId={activeTab.chatId ?? streamChatId}
                  onOpenScratchpad={(fileId) => {
                    if (activeTab.messageId) {
                      void handleOpenScratchpadTab(
                        activeTab.messageId,
                        activeTab.chatId ?? streamChatId,
                        fileId,
                      );
                    }
                  }}
                />
              ) : (
                <div className="text-muted-foreground p-4 text-xs">
                  Subagent step is not in the current branch.
                </div>
              )
            ) : null
          }
          forksPanel={
            canOpenForks && activeChatId ? (
              <ForksPanel
                currentChatId={activeChatId}
                forks={forks}
                isLoading={isForksLoading}
                error={forksError}
                onRetry={refreshForks}
                onDuplicateChat={() => void handleDuplicateChat()}
                isDuplicating={isDuplicating}
              />
            ) : null
          }
        />
      </div>
    </GenerativeUIProvider>
  );
}
