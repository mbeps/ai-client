"use client";

import { memo, useCallback, useMemo, useState } from "react";
import { AssistantMessageBody } from "@/components/chat/message/assistant-message-body";
import { AttachmentGallery } from "@/components/chat/message/attachment-gallery";
import { CitationsList } from "@/components/chat/message/citations-list";
import { CompactionDivider } from "@/components/chat/message/compaction-divider";
import {
  MessageActionSection,
  MessageHeader,
} from "@/components/chat/message/message-bubble-header";
import { deriveMessageBubbleViewData } from "@/components/chat/message/message-bubble-view-data";
import { MessageTimelineSection } from "@/components/chat/message/message-timeline-section";
import { UserMessageBody } from "@/components/chat/message/user-message-body";
import { SITE_CONFIG } from "@/config/site";
import { extractMessageArtifacts } from "@/lib/chat/extract-message-artifacts";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import { isCompactionMessage } from "@/lib/chat/is-compaction-message";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { useAppStore } from "@/lib/store/use-app-store";
import { cn } from "@/lib/utils";
import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";
import type { Agent } from "@/types/agent/agent";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Attachment } from "@/types/attachment/attachment";
import type { Citation } from "@/types/chat/citation";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { Project } from "@/types/project/project";
import type { Prompt } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { Skill } from "@/types/skill/skill";
import type { ApprovalMode } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

const EMPTY_PROMPTS: Prompt[] = [];
const EMPTY_SKILLS: Skill[] = [];
const EMPTY_PROJECTS: Project[] = [];

/**
 * Renders the user attachment section component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function UserAttachmentSection({
  isUser,
  attachments,
}: {
  isUser: boolean;
  attachments?: Attachment[];
}) {
  if (!isUser || !attachments || attachments.length === 0) return null;
  return <AttachmentGallery attachments={attachments} />;
}

/**
 * Props for the MessageBubble component.
 * Defines message data, callbacks, and rendering context for conversation threads.
 */
interface MessageBubbleProps {
  /** The message node from the conversation tree to render. */
  message: Message;
  /** Parent message in the thread tree, if any. */
  parentMessage?: Message | null;
  /** Whether this message is the last one in the current thread. */
  isLatest: boolean;
  /** Assistant ID bound to the chat. */
  assistantId?: string | null;
  /** Optional agents list to resolve agent names. */
  assistants?: Agent[];
  /** Callback to delete this message from the conversation tree. */
  onDelete?: (id: string) => void;
  /** Callback to edit this message, which creates a new branch. */
  onEdit?: (
    id: string,
    newContent: string,
    attachments: Attachment[],
    model: string,
    serverIds: string[],
    toolIds: string[],
    promptId?: string | string[],
    assistantId?: string,
    kbs?: string[],
    selectedSkillIds?: string[],
    subagentsEnabled?: boolean,
    subagentModelId?: string,
    reasoningEffort?: ReasoningEffort,
    subagentIds?: string[],
    approvalMode?: ApprovalMode,
  ) => void;
  /** Callback to regenerate an assistant response. */
  onRegenerate?: (id: string) => void;
  /** Callback to fork the chat from this message. */
  onFork?: (id: string) => void;
  /** Whether a fork operation is currently in progress. */
  isForking?: boolean;
  /** Whether the chat is currently streaming a response. */
  isStreaming?: boolean;
  /** Number of direct forks branched from this message. */
  forkCount?: number;
  /** Callback to open the Forks lineage tree tab. */
  onOpenForksTab?: () => void;
  // Branching props
  /** All sibling messages sharing the same parent; enables branch navigation. */
  siblings: Message[];
  /** Zero-based index of this message among its siblings. */
  currentSiblingIndex: number;
  /** Callback invoked with a sibling's ID when the user clicks a branch arrow. */
  onNavigateBranch?: (siblingId: string) => void;
  /** The full reasoning/thinking text produced by the model. */
  reasoning?: string;
  /** True while the model is actively streaming its reasoning. */
  isStreamingReasoning?: boolean;
  /** Callback to toggle a canvas artifact. */
  onToggleArtifact?: (artifact: ArtifactData) => void;
  /** Callback to open a turn's scratchpad in the right sidebar. */
  onOpenScratchpad?: (messageId: string, chatId?: string) => void;
  /** Callback to open a subagent trace in the right sidebar. */
  onOpenSubagent?: (
    toolCallId: string,
    meta?: { messageId?: string; chatId?: string; label?: string },
  ) => void;
  /** Active subagent tool call id if a subagent tab is currently open. */
  activeSubagentToolCallId?: string | null;
  /** Active artifact id if canvas is currently open. */
  activeArtifactId?: string | null;
  /** Whether canvas panel is currently open. */
  isCanvasOpen?: boolean;
  /** Optional citations to show during streaming before they are persisted in metadata. */
  streamingCitations?: Citation[];
  /** Tool invocations currently in flight during streaming. */
  activeToolCalls?: ToolCallState[];
  /** Knowledge bases available for display in KB chips. */
  knowledgebases?: KnowledgebaseWithCount[];
  /** Optional chat ID for scratchpad authorization. */
  chatId?: string;
  /** Available MCP servers for tool selection in edit mode. */
  servers?: (McpServer | PublicMcpServer)[];
  /** Active thread messages for live context token calculation in edit mode. */
  thread?: Message[];
  /** Lifted session user avatar URL for user message headers. */
  userImage?: string | null;
  /** Lifted session user display name for user message headers. */
  userName?: string | null;
  /** Whether the user has no configured chat models (lifted from MessageThread). */
  hasNoModels?: boolean;
  /** Whether user chat models are currently loading (lifted from MessageThread). */
  isModelsLoading?: boolean;
}

/**
 * Renders the message bubble component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export const MessageBubble = memo(function MessageBubble(
  props: MessageBubbleProps,
) {
  const {
    message,
    parentMessage,
    assistantId,
    assistants: assistantsProp,
    onDelete,
    onEdit,
    siblings,
    currentSiblingIndex,
    onNavigateBranch,
    reasoning,
    isStreamingReasoning,
    onRegenerate,
    onFork,
    isForking,
    isStreaming,
    forkCount,
    onOpenForksTab,
    onToggleArtifact,
    onOpenScratchpad,
    onOpenSubagent,
    activeSubagentToolCallId,
    activeArtifactId,
    isCanvasOpen,
    streamingCitations,
    activeToolCalls,
    knowledgebases = [],
    chatId,
    servers,
    thread,
    userImage,
    userName,
    hasNoModels,
    isModelsLoading,
  } = props;
  const isUser = message.role === "user";
  const [isEditing, setIsEditing] = useState(false);
  const prompts = useAppStore((state) =>
    isUser ? state.prompts : EMPTY_PROMPTS,
  );
  const skills = useAppStore((state) => (isUser ? state.skills : EMPTY_SKILLS));
  const storeAgents = useAppStore((state) => state.agents);
  const chatAgentId = useAppStore((state) =>
    chatId ? state.chats[chatId]?.agentId : undefined,
  );
  const chatProjectId = useAppStore((state) =>
    chatId ? state.chats[chatId]?.projectId : undefined,
  );
  const projects = useAppStore((state) =>
    isUser && isEditing ? state.projects : EMPTY_PROJECTS,
  );
  const assistantsList = assistantsProp ?? storeAgents;
  const effectiveChatAssistantId = chatAgentId ?? assistantId ?? undefined;
  const currentProject =
    isUser && isEditing && chatProjectId
      ? projects.find((p) => p.id === chatProjectId)
      : undefined;
  const currentAssistant = effectiveChatAssistantId
    ? assistantsList?.find((a) => a.id === effectiveChatAssistantId)
    : undefined;

  const viewData = useMemo(
    () => deriveMessageBubbleViewData(message, isUser, streamingCitations),
    [message, isUser, streamingCitations],
  );

  const resolvedAssistantName = useMemo(() => {
    if (isUser) return undefined;

    const parentMeta = parentMessage
      ? parseMessageMetadata(parentMessage.metadata)
      : null;
    const effectiveAssistantId =
      parentMeta?.assistantId ??
      viewData.parsedMetadata.assistantId ??
      assistantId;

    if (effectiveAssistantId && Array.isArray(assistantsList)) {
      const matched = assistantsList.find((a) => a.id === effectiveAssistantId);
      if (matched?.name) {
        return matched.name;
      }
    }

    return SITE_CONFIG.DEFAULT_ASSISTANT_NAME;
  }, [
    isUser,
    parentMessage,
    viewData.parsedMetadata.assistantId,
    assistantId,
    assistantsList,
  ]);

  const messageArtifacts = useMemo(
    () => extractMessageArtifacts(message, activeToolCalls),
    [message, activeToolCalls],
  );

  const messageDownloads = useMemo(
    () => extractMessageDownloads(message, activeToolCalls),
    [message, activeToolCalls],
  );

  const handleStartEdit = useCallback(() => setIsEditing(true), []);
  const handleCancel = useCallback(() => setIsEditing(false), []);

  const handleSaveMessage = useCallback(
    (
      content: string,
      attachments: Attachment[],
      model: string,
      serverIds: string[],
      toolIds: string[],
      promptId?: string | string[],
      selectedAssistantId?: string,
      kbs?: string[],
      selectedSkillIds?: string[],
      subagentsEnabled?: boolean,
      subagentModelId?: string,
      reasoningEffort?: ReasoningEffort,
      subagentIds?: string[],
      approvalMode?: ApprovalMode,
    ) => {
      onEdit?.(
        message.id,
        content,
        attachments,
        model,
        serverIds,
        toolIds,
        promptId,
        selectedAssistantId,
        kbs,
        selectedSkillIds,
        subagentsEnabled,
        subagentModelId,
        reasoningEffort,
        subagentIds,
        approvalMode,
      );
      handleCancel();
    },
    [message.id, onEdit, handleCancel],
  );

  if (isCompactionMessage(props.message)) {
    return (
      <CompactionDivider message={props.message} onDelete={props.onDelete} />
    );
  }

  return (
    <div
      className={cn(
        "group flex w-full flex-col gap-2 p-4",
        isUser ? "" : "bg-muted/30 rounded-lg",
        isEditing && "relative z-30",
      )}
    >
      <MessageHeader
        isUser={isUser}
        image={userImage}
        name={userName}
        agentName={resolvedAssistantName}
      />

      <div className={cn("min-w-0 flex-1", !isEditing && "overflow-hidden")}>
        <div className="text-sm">
          <MessageTimelineSection
            isUser={isUser}
            reasoning={reasoning}
            isStreamingReasoning={isStreamingReasoning}
            toolData={viewData.toolData}
            activeToolCalls={activeToolCalls}
            pendingApprovals={viewData.parsedMetadata.pendingApprovals}
            messageId={message.id}
            chatId={chatId}
            onOpenScratchpad={onOpenScratchpad}
            onOpenSubagent={onOpenSubagent}
            activeSubagentToolCallId={activeSubagentToolCallId}
          />

          {!isEditing && (
            <UserAttachmentSection
              isUser={isUser}
              attachments={message.attachments}
            />
          )}

          {isUser ? (
            <UserMessageBody
              promptIds={viewData.promptIds}
              prompts={prompts}
              selectedSkillIds={viewData.selectedSkillIds}
              skills={skills}
              selectedKbIds={viewData.selectedKbIds}
              knowledgebases={knowledgebases}
              attachments={message.attachments}
              assistant={
                viewData.parsedMetadata.assistantId
                  ? assistantsList?.find(
                      (a) => a.id === viewData.parsedMetadata.assistantId,
                    )
                  : undefined
              }
              isEditing={isEditing}
              displayContent={viewData.displayContent}
              editProps={
                isEditing
                  ? {
                      initialValue: viewData.displayContent,
                      initialModelId: viewData.parsedMetadata.modelId,
                      initialAttachments: message.attachments ?? [],
                      initialSelectedServerIds:
                        viewData.parsedMetadata.selectedServerIds,
                      initialSelectedTools:
                        viewData.parsedMetadata.selectedTools,
                      initialSelectedPromptId:
                        viewData.promptIds.length > 0
                          ? viewData.promptIds
                          : viewData.parsedMetadata.promptMeta?.promptId,
                      initialSelectedAssistantId:
                        viewData.parsedMetadata.assistantId ??
                        assistantId ??
                        undefined,
                      initialSelectedKbs: viewData.parsedMetadata.selectedKbIds,
                      initialSelectedSkillIds:
                        viewData.parsedMetadata.selectedSkillIds,
                      initialSubagentsEnabled:
                        viewData.parsedMetadata.subagentsEnabled,
                      initialSubagentModelId:
                        viewData.parsedMetadata.subagentModelId,
                      initialSubagentIds: viewData.parsedMetadata.subagentIds,
                      initialReasoningEffort:
                        viewData.parsedMetadata.reasoningEffort,
                      initialApprovalMode: viewData.parsedMetadata.approvalMode,
                      servers,
                      thread,
                      activeChatAssistantId: assistantId,
                      projectId: chatProjectId,
                      assistantId: effectiveChatAssistantId,
                      promptMode:
                        currentAssistant?.promptMode ??
                        currentProject?.promptMode,
                      promptIds:
                        currentAssistant?.promptIds ??
                        currentProject?.promptIds,
                      skillMode:
                        currentAssistant?.skillMode ??
                        currentProject?.skillMode,
                      skillIds:
                        currentAssistant?.skillIds ?? currentProject?.skillIds,
                      onCancel: handleCancel,
                      onSend: handleSaveMessage,
                    }
                  : undefined
              }
            />
          ) : (
            <AssistantMessageBody
              messageArtifacts={messageArtifacts}
              messageDownloads={messageDownloads}
              content={message.content}
              isCanvasOpen={isCanvasOpen}
              activeArtifactId={activeArtifactId}
              onToggleArtifact={onToggleArtifact}
              createdAt={message.createdAt}
              isStopped={Boolean(viewData.parsedMetadata.stopped)}
              uiSnapshots={viewData.parsedMetadata.uiSnapshots}
            />
          )}
          <CitationsList citations={viewData.citations} />
        </div>

        <MessageActionSection
          isEditing={isEditing}
          message={message}
          isUser={isUser}
          onEdit={onEdit ? handleStartEdit : undefined}
          onDelete={onDelete}
          siblings={siblings}
          currentSiblingIndex={currentSiblingIndex}
          onNavigateBranch={onNavigateBranch}
          onRegenerate={onRegenerate}
          onFork={onFork}
          isForking={isForking}
          isStreaming={isStreaming}
          forkCount={forkCount}
          onOpenForksTab={onOpenForksTab}
          editContent={viewData.promptMeta?.userContent}
          metadata={viewData.parsedMetadata}
          hasNoModels={hasNoModels}
          isModelsLoading={isModelsLoading}
        />
      </div>
    </div>
  );
});
