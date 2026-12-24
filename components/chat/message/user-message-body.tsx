"use client";

import {
  Bot,
  BrainCircuit,
  Command,
  Database,
  Paperclip,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo } from "react";
import type { KnowledgebaseWithCount } from "@/actions/knowledgebases/list-knowledgebases";
import { ChatInput } from "@/components/chat/chat-input";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { UserMessageContextChips } from "@/components/chat/message/user-message-context-chips";
import {
  buildInlineMentionTokens,
  type InlineMentionKind,
  type InlineMentionToken,
  splitTextByInlineMentions,
} from "@/lib/chat/inline-mentions";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { SkillMode } from "@/schemas/skill/skill-config";
import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Configuration and callbacks for ChatInput when editing a message.
 *
 * @author Maruf Bepary
 */
export interface UserMessageEditProps {
  initialValue: string;
  initialModelId?: string | null;
  initialAttachments?: Attachment[];
  initialSelectedServerIds?: string[] | null;
  initialSelectedTools?: readonly string[] | string[] | null;
  initialSelectedPromptId?: string | string[] | null;
  initialSelectedAssistantId?: string | null;
  initialSelectedKbs?: string[] | null;
  initialSelectedSkillIds?: string[] | null;
  initialSubagentsEnabled?: boolean | null;
  initialSubagentModelId?: string | null;
  initialSubagentIds?: readonly string[] | string[] | null;
  initialReasoningEffort?: ReasoningEffort | null;
  initialApprovalMode?: ApprovalMode | null;
  servers?: (McpServer | PublicMcpServer)[];
  activeChatAssistantId?: string | null;
  projectId?: string | null;
  assistantId?: string | null;
  promptMode?: "all" | "none" | "specific" | null;
  promptIds?: string[];
  skillMode?: SkillMode | null;
  skillIds?: string[];
  thread?: Message[];
  onSend: (
    content: string,
    attachments: Attachment[],
    model: string,
    selectedServerIds: string[],
    selectedTools: string[],
    selectedPromptId?: string | string[],
    selectedAssistantId?: string,
    selectedKnowledgebases?: string[],
    selectedSkillIds?: string[],
    subagentsEnabled?: boolean,
    subagentModelId?: string,
    reasoningEffort?: ReasoningEffort,
    subagentIds?: string[],
    approvalMode?: ApprovalMode,
  ) => void;
  onCancel: () => void;
}

/**
 * Represents user message body props.
 *
 * @author Maruf Bepary
 */
export interface UserMessageBodyProps {
  promptIds: string[];
  prompts: Array<{ id: string; title?: string; shortcut?: string }>;
  selectedSkillIds: string[];
  skills: Array<{ id: string; name: string; displayName?: string }>;
  selectedKbIds: string[];
  knowledgebases: KnowledgebaseWithCount[];
  attachments?: Array<{ id: string; name: string }>;
  assistant?: { id?: string; name: string } | null;
  isEditing: boolean;
  displayContent: string;
  editProps?: UserMessageEditProps;
}

function MentionKindIcon({ kind }: { kind: InlineMentionKind }) {
  switch (kind) {
    case "skill":
      return <BrainCircuit className="text-primary h-3 w-3 shrink-0" />;
    case "mcp-prompt":
      return <Zap className="h-3 w-3 shrink-0 text-amber-500" />;
    case "kb":
      return <Database className="text-muted-foreground h-3 w-3 shrink-0" />;
    case "assistant":
      return <Bot className="text-muted-foreground h-3 w-3 shrink-0" />;
    case "attachment":
      return <Paperclip className="text-muted-foreground h-3 w-3 shrink-0" />;
    default:
      return <Command className="text-muted-foreground h-3 w-3 shrink-0" />;
  }
}

function InlineMentionPill({
  value,
  mention,
}: {
  value: string;
  mention: InlineMentionToken;
}) {
  const pillClass =
    "bg-muted/60 hover:bg-muted inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-xs font-medium transition-colors";
  const inner = (
    <>
      <MentionKindIcon kind={mention.kind} />
      <span>{value}</span>
    </>
  );

  if (mention.href) {
    return (
      <Link
        href={mention.href}
        target="_blank"
        rel="noopener noreferrer"
        className={pillClass}
      >
        {inner}
      </Link>
    );
  }

  return <span className={pillClass}>{inner}</span>;
}

/**
 * Renders the user message body component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function UserMessageBody({
  promptIds,
  prompts,
  selectedSkillIds,
  skills,
  selectedKbIds,
  knowledgebases,
  attachments,
  assistant,
  isEditing,
  displayContent,
  editProps,
}: UserMessageBodyProps) {
  const inlineMentionTokens = useMemo(
    () =>
      buildInlineMentionTokens({
        assistant,
        prompts: promptIds.map((id) => {
          const entry = prompts.find((p) => p.id === id);
          return {
            id,
            title: entry?.title,
            shortcut: entry?.shortcut,
            isMcp: id.startsWith("mcp:"),
          };
        }),
        skills: selectedSkillIds
          .map((skillId) =>
            skills.find((s) => s.id === skillId || s.name === skillId),
          )
          .filter((s): s is (typeof skills)[number] => Boolean(s)),
        knowledgebases: selectedKbIds
          .map((kbId) => knowledgebases.find((k) => k.id === kbId))
          .filter((k): k is KnowledgebaseWithCount => Boolean(k)),
        attachments,
      }),
    [
      assistant,
      promptIds,
      prompts,
      selectedSkillIds,
      skills,
      selectedKbIds,
      knowledgebases,
      attachments,
    ],
  );

  const renderInlineMentionText = useCallback(
    (text: string) => {
      const segments = splitTextByInlineMentions(text, inlineMentionTokens);
      if (!segments.some((s) => s.type === "mention")) return text;
      return segments.map((segment, index) =>
        segment.type === "mention" ? (
          <InlineMentionPill
            key={`m-${index}`}
            value={segment.value}
            mention={segment.mention}
          />
        ) : (
          segment.value
        ),
      );
    },
    [inlineMentionTokens],
  );

  if (isEditing && editProps) {
    return (
      <ChatInput
        initialValue={editProps.initialValue}
        initialModelId={editProps.initialModelId ?? undefined}
        initialAttachments={editProps.initialAttachments}
        initialSelectedServerIds={
          editProps.initialSelectedServerIds ?? undefined
        }
        initialSelectedTools={editProps.initialSelectedTools ?? undefined}
        initialSelectedPromptId={editProps.initialSelectedPromptId ?? undefined}
        initialSelectedAssistantId={
          editProps.initialSelectedAssistantId ?? undefined
        }
        initialSelectedKbs={editProps.initialSelectedKbs ?? undefined}
        initialSelectedSkillIds={editProps.initialSelectedSkillIds ?? undefined}
        initialSubagentsEnabled={editProps.initialSubagentsEnabled ?? undefined}
        initialSubagentModelId={editProps.initialSubagentModelId ?? undefined}
        initialSubagentIds={editProps.initialSubagentIds ?? undefined}
        initialReasoningEffort={editProps.initialReasoningEffort ?? undefined}
        initialApprovalMode={editProps.initialApprovalMode ?? undefined}
        servers={editProps.servers}
        thread={editProps.thread}
        activeChatAssistantId={editProps.activeChatAssistantId}
        projectId={editProps.projectId}
        assistantId={editProps.assistantId}
        promptMode={editProps.promptMode ?? undefined}
        promptIds={editProps.promptIds}
        skillMode={editProps.skillMode ?? undefined}
        skillIds={editProps.skillIds}
        canMentionAssistant={!editProps.activeChatAssistantId}
        submitLabel="Save & Submit"
        placeholder="Edit your message... Use / for skills, prompts, agents, and knowledgebases"
        onCancel={editProps.onCancel}
        onSend={editProps.onSend}
        className="my-2 max-w-none md:mb-0"
      />
    );
  }

  return (
    <div>
      <UserMessageContextChips
        promptIds={promptIds}
        prompts={prompts}
        selectedSkillIds={selectedSkillIds}
        skills={skills}
        selectedKbIds={selectedKbIds}
        knowledgebases={knowledgebases}
      />
      <MarkdownRenderer
        content={displayContent}
        inlineMentionRenderer={
          inlineMentionTokens.length > 0 ? renderInlineMentionText : undefined
        }
      />
    </div>
  );
}
