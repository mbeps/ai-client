"use client";

import { Fragment, memo, useCallback, useMemo } from "react";
import { ForkDivider } from "@/components/chat/message/fork-divider";
import { MessageBubble } from "@/components/chat/message-bubble";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import { useUserModels } from "@/hooks/use-user-models";
import { authClient } from "@/lib/auth/auth-client";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Attachment } from "@/types/attachment/attachment";
import type { Chat } from "@/types/chat/chat";
import type { ChatForkNode } from "@/types/chat/chat-fork";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Props for the MessageThread component.
 */
interface MessageThreadProps {
  /** The linearised message thread (leaf-to-root) to render. */
  thread: Message[];
  /** The full chat record (for message lookups and assistant ID). */
  chat: Chat;
  /** Callback to edit a message (creates a new branch). */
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
  /** Callback to delete a message. */
  onDelete?: (id: string) => void;
  /** Callback to regenerate an assistant response. */
  onRegenerate?: (id: string) => void;
  /** Callback to fork the chat from a persisted message. */
  onFork?: (id: string) => void;
  /** Whether a fork operation is currently in progress. */
  isForking?: boolean;
  /** Whether the chat is currently streaming a response. */
  isStreaming?: boolean;
  /** Map of source message IDs to direct fork counts. */
  forkCountByMessageId?: Map<string, number>;
  /** Parent fork node when this chat was forked from another chat. */
  parentFork?: ChatForkNode | null;
  /** Callback to open the Forks lineage tree tab. */
  onOpenForksTab?: () => void;
  /** Callback to navigate to a sibling branch by message ID. */
  onNavigateBranch?: (messageId: string) => void;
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
  /** Available MCP servers for tool selection in message edit mode. */
  servers?: (McpServer | PublicMcpServer)[];
}

/**
 * Renders the list of messages in the active conversation thread.
 * Handles empty state (no messages yet) and computes sibling navigation
 * context for each message to enable branch switching arrows.
 *
 * @param props - Thread data, callbacks, and chat context.
 * @returns A fragment of MessageBubble components or an empty-state prompt.
 */
export const MessageThread = memo(function MessageThread({
  thread,
  chat,
  onEdit,
  onDelete,
  onRegenerate,
  onFork,
  isForking,
  isStreaming,
  forkCountByMessageId,
  parentFork,
  onOpenForksTab,
  onNavigateBranch,
  onToggleArtifact,
  onOpenScratchpad,
  onOpenSubagent,
  activeSubagentToolCallId,
  activeArtifactId,
  isCanvasOpen,
  servers,
}: MessageThreadProps) {
  const { knowledgebases } = useKnowledgebases();
  const { data: session } = authClient.useSession();
  const { models, isLoading: isModelsLoading } = useUserModels("chat");
  const hasNoModels = !isModelsLoading && models.length === 0;
  const userImage = session?.user?.image;
  const userName = session?.user?.name;

  const handleNavigateBranch = useCallback(
    (siblingId: string) => {
      onNavigateBranch?.(siblingId);
    },
    [onNavigateBranch],
  );

  const siblingsByMessageId = useMemo(() => {
    const rootSiblings = Object.values(chat.messages).filter(
      (m) => !m.parentId,
    );
    const map = new Map<
      string,
      { parent: Message | null; siblings: Message[]; currentIndex: number }
    >();

    for (const msg of thread) {
      const parent = msg.parentId
        ? (chat.messages[msg.parentId] ?? null)
        : null;
      const siblings = parent
        ? parent.childrenIds
            .map((id) => chat.messages[id])
            .filter((m): m is Message => Boolean(m))
        : rootSiblings;
      const currentIndex = siblings.findIndex((s) => s.id === msg.id);
      map.set(msg.id, { parent, siblings, currentIndex });
    }
    return map;
  }, [thread, chat.messages]);

  if (thread.length === 0) {
    return (
      <div className="flex h-[50vh] flex-col items-center justify-center text-center opacity-50">
        <h2 className="mb-2 text-2xl font-bold">How can I help you today?</h2>
        <p>Try asking for a diagram, math formula, or standard text.</p>
      </div>
    );
  }

  return (
    <>
      {thread.map((msg, index) => {
        const entry = siblingsByMessageId.get(msg.id);
        const parent = entry?.parent ?? null;
        const siblings = entry?.siblings ?? [];
        const currentIndex = entry?.currentIndex ?? -1;
        const isForkPoint = chat.forkPointMessageId === msg.id;

        return (
          <Fragment key={msg.id}>
            <MessageBubble
              message={msg}
              parentMessage={parent}
              isLatest={index === thread.length - 1}
              assistantId={chat?.agentId}
              onDelete={onDelete}
              onEdit={onEdit}
              onRegenerate={onRegenerate}
              onFork={onFork}
              isForking={isForking}
              isStreaming={isStreaming}
              forkCount={forkCountByMessageId?.get(msg.id) ?? 0}
              onOpenForksTab={onOpenForksTab}
              siblings={siblings}
              currentSiblingIndex={currentIndex}
              onNavigateBranch={
                onNavigateBranch ? handleNavigateBranch : undefined
              }
              reasoning={msg.reasoning}
              isStreamingReasoning={false}
              onToggleArtifact={onToggleArtifact}
              onOpenScratchpad={onOpenScratchpad}
              onOpenSubagent={onOpenSubagent}
              activeSubagentToolCallId={activeSubagentToolCallId}
              activeArtifactId={activeArtifactId}
              isCanvasOpen={isCanvasOpen}
              knowledgebases={knowledgebases}
              chatId={chat.id}
              servers={servers}
              thread={thread}
              userImage={userImage}
              userName={userName}
              hasNoModels={hasNoModels}
              isModelsLoading={isModelsLoading}
            />
            {isForkPoint && (
              <ForkDivider
                parentFork={parentFork}
                onOpenForksTab={onOpenForksTab}
              />
            )}
          </Fragment>
        );
      })}
    </>
  );
});
