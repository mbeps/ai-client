"use client";

import { memo, useMemo } from "react";
import { ArtifactPanel } from "@/components/chat/artifact-panel";
import { ChatFilesPanel } from "@/components/chat/chat-files-panel";
import { ForksPanel } from "@/components/chat/forks-panel";
import { SubagentTraceDetails } from "@/components/chat/message/subagent-trace-details";
import { ScratchpadPanel } from "@/components/chat/scratchpad-panel";
import { extractSubagentOutputText } from "@/lib/chat/extract-subagent-output";
import { parseSubagentResult } from "@/lib/chat/parse-subagent-parts";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { ForksPanelProps } from "@/types/components/chat/forks-panel";
import type { ChatPanelTab } from "@/types/components/chat/use-chat-artifact-panel";
import type { TraceStep } from "@/types/lib/chat/build-trace-steps";
import type {
  ChatFileItem,
  ChatFilesSummary,
} from "@/types/lib/chat/collect-chat-files";

/**
 * Props for {@link ChatSidePanel}.
 */
interface ChatSidePanelProps {
  isOpen: boolean;
  activeChatId: string | null;
  streamChatId: string;
  activeArtifact: ArtifactData | null;
  onClose: () => void;
  artifacts: ArtifactData[];
  currentIndex: number;
  onNavigate: (index: number) => void;
  onUpdate: (newContent: string) => void;
  openTabs: ChatPanelTab[];
  activeTab: ChatPanelTab | null;
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onOpenArtifactTab: (artifactId: string) => void;
  onOpenNewTab: () => void;
  canOpenForks: boolean;
  forks: ForksPanelProps["forks"];
  isForksLoading: boolean;
  forksError: string | null;
  onRetryForks: () => void;
  onOpenForksTab: () => void;
  onDuplicateChat: () => void;
  isDuplicating: boolean;
  canOpenFiles: boolean;
  chatFiles: ChatFilesSummary;
  onOpenFilesTab: () => void;
  onDeleteChatFile: (item: ChatFileItem) => Promise<void>;
  activeSubagentStep: Extract<TraceStep, { kind: "subagent" }> | null;
  onOpenScratchpadTab: (
    messageId: string,
    scratchpadChatId?: string,
    fileId?: string,
  ) => Promise<void>;
  onRefreshScratchpadFile: (
    fileId: string,
    messageId: string,
    scratchpadChatId?: string,
  ) => Promise<void>;
}

/**
 * Memoized wrapper around ArtifactPanel that constructs secondary panel JSX
 * (files, scratchpad, subagent, forks) only when the panel is open and the
 * corresponding tab is active, preserving memo(ArtifactPanel) bailout during
 * high-frequency streaming deltas.
 */
export const ChatSidePanel = memo(function ChatSidePanel({
  isOpen,
  activeChatId,
  streamChatId,
  activeArtifact,
  onClose,
  artifacts,
  currentIndex,
  onNavigate,
  onUpdate,
  openTabs,
  activeTab,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onOpenArtifactTab,
  onOpenNewTab,
  canOpenForks,
  forks,
  isForksLoading,
  forksError,
  onRetryForks,
  onOpenForksTab,
  onDuplicateChat,
  isDuplicating,
  canOpenFiles,
  chatFiles,
  onOpenFilesTab,
  onDeleteChatFile,
  activeSubagentStep,
  onOpenScratchpadTab,
  onRefreshScratchpadFile,
}: ChatSidePanelProps) {
  const filesPanel = useMemo(
    () =>
      isOpen && canOpenFiles && activeTab?.kind === "files" ? (
        <ChatFilesPanel summary={chatFiles} onDelete={onDeleteChatFile} />
      ) : null,
    [isOpen, canOpenFiles, activeTab?.kind, chatFiles, onDeleteChatFile],
  );

  const scratchpadPanel = useMemo(
    () =>
      isOpen && activeTab?.kind === "scratchpad" ? (
        <ScratchpadPanel
          file={activeTab.file}
          onRefresh={() =>
            onRefreshScratchpadFile(
              activeTab.file.id,
              activeTab.messageId,
              activeTab.chatId ?? streamChatId,
            )
          }
        />
      ) : null,
    [isOpen, activeTab, onRefreshScratchpadFile, streamChatId],
  );

  const subagentPanel = useMemo(() => {
    if (!isOpen || activeTab?.kind !== "subagent") return null;
    if (!activeSubagentStep) {
      return (
        <div className="text-muted-foreground p-4 text-xs">
          Subagent step is not in the current branch.
        </div>
      );
    }
    return (
      <SubagentTraceDetails
        taskBrief={activeSubagentStep.taskBrief}
        inputData={activeSubagentStep.inputData}
        result={activeSubagentStep.result}
        parsed={parseSubagentResult(activeSubagentStep.result)}
        outputText={extractSubagentOutputText(activeSubagentStep.result)}
        isRunning={activeSubagentStep.state === "running"}
        canUseScratchpad={true}
        messageId={activeTab.messageId}
        chatId={activeTab.chatId ?? streamChatId}
        onOpenScratchpad={(fileId) => {
          if (activeTab.messageId) {
            void onOpenScratchpadTab(
              activeTab.messageId,
              activeTab.chatId ?? streamChatId,
              fileId,
            );
          }
        }}
      />
    );
  }, [
    isOpen,
    activeTab,
    activeSubagentStep,
    streamChatId,
    onOpenScratchpadTab,
  ]);

  const forksPanel = useMemo(
    () =>
      isOpen && canOpenForks && activeChatId && activeTab?.kind === "forks" ? (
        <ForksPanel
          currentChatId={activeChatId}
          forks={forks}
          isLoading={isForksLoading}
          error={forksError}
          onRetry={onRetryForks}
          onDuplicateChat={onDuplicateChat}
          isDuplicating={isDuplicating}
        />
      ) : null,
    [
      isOpen,
      canOpenForks,
      activeChatId,
      activeTab?.kind,
      forks,
      isForksLoading,
      forksError,
      onRetryForks,
      onDuplicateChat,
      isDuplicating,
    ],
  );

  return (
    <ArtifactPanel
      isOpen={isOpen}
      artifact={activeArtifact}
      onClose={onClose}
      artifacts={artifacts}
      currentIndex={currentIndex}
      onNavigate={onNavigate}
      onUpdate={onUpdate}
      openTabs={openTabs}
      activeTabId={activeTabId}
      onSelectTab={onSelectTab}
      onCloseTab={onCloseTab}
      onOpenArtifactTab={onOpenArtifactTab}
      onOpenNewTab={onOpenNewTab}
      canOpenForks={canOpenForks}
      forkCount={forks.length}
      onOpenForksTab={onOpenForksTab}
      canOpenFiles={canOpenFiles}
      fileCount={chatFiles.totalCount}
      onOpenFilesTab={onOpenFilesTab}
      filesPanel={filesPanel}
      scratchpadPanel={scratchpadPanel}
      subagentPanel={subagentPanel}
      forksPanel={forksPanel}
    />
  );
});
