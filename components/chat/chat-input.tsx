"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActiveSelectionChips } from "@/components/chat/input/active-selection-chips";
import { ChatInputAttachmentList } from "@/components/chat/input/chat-input-attachment-list";
import { ChatInputToolbar } from "@/components/chat/input/chat-input-toolbar";
import { InlineMentionTextarea } from "@/components/chat/input/inline-mention-textarea";
import { ModelCapabilityBanner } from "@/components/chat/input/model-capability-banner";
import { useChatInputServices } from "@/components/chat/input/use-chat-input-services";
import { useChatInteraction } from "@/components/chat/input/use-chat-interaction";
import { MentionCommands } from "@/components/chat/mention-commands";
import { filterAccessiblePrompts } from "@/components/chat/prompt-picker/prompt-picker-utils";
import { SubagentConfigDialog } from "@/components/chat/subagent-config-dialog";
import { CHAT_ATTACHMENT_ACCEPT } from "@/config/attachments";
import type {
  MentionItem,
  MentionTrigger,
  MentionTypeFilter,
} from "@/hooks/chat/use-mention-commands";
import { buildInlineMentionTokens } from "@/lib/chat/inline-mentions";
import { filterAccessibleSkills } from "@/lib/skills/filter-accessible-skills";
import { cn } from "@/lib/utils";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Snapshot of the composer's live model and tool selections, reported to parent
 * containers so widget follow-ups mirror the active composer state.
 */
export interface ChatComposerSelections {
  modelId: string;
  serverIds: string[];
  selectedTools: string[];
  kbIds: string[];
  skillIds: string[];
  subagentsEnabled: boolean;
  subagentModelId?: string;
  subagentIds: string[];
  reasoningEffort: ReasoningEffort;
  approvalMode: ApprovalMode;
}

/**
 * Props for the ChatInput component.
 * Defines behavior callbacks and UI configuration for message input.
 */
export interface ChatInputProps {
  /** Optional chat session identifier for persisting user tool choices. */
  chatId?: string;
  onCompact?: (modelId?: string) => void | Promise<void>;
  isCompacting?: boolean;

  /**
   * Callback invoked when user submits a message with content, attachments,
   * model selection, MCP tools, knowledgebases, and skills.
   */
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
    onOptimisticMessage?: () => void,
  ) => unknown;

  /** Optional callback for cancellation (e.g., when used as an edit form). */
  onCancel?: () => void;

  /** If true, input is disabled and send button shows stop icon. */
  isLoading?: boolean;

  /** Callback to stop an in-progress generation (e.g., from useStreamResponse). */
  onStop?: () => void;

  /** Available MCP servers for tool selection; if omitted, tools section is hidden. */
  servers?: (McpServer | PublicMcpServer)[];

  /** Initial content for the textarea. */
  initialValue?: string;

  /** Initial model ID to select. */
  initialModelId?: string;

  /** Initial attachments to display. */
  initialAttachments?: Attachment[];

  /** Initial MCP server IDs to select. */
  initialSelectedServerIds?: string[];

  /**
   * Initial tool identifiers to select.
   * Defaults to DEFAULT_ENABLED_TOOLS (e.g., internal tools such as Canvas).
   *
   * @decision Architecture Approach 1 - Active by default tools: internal tools are
   * pre-selected on initialisation, allowing immediate use without manual user activation.
   */
  initialSelectedTools?: readonly string[] | string[];

  /** Initial prompt ID or IDs if editing a slash-command message. */
  initialSelectedPromptId?: string | string[];

  /** Initial assistant ID if editing a message that used an assistant mention. */
  initialSelectedAssistantId?: string;

  /** Initial knowledgebase IDs to select. */
  initialSelectedKbs?: string[];

  /** Initial skill IDs to select. */
  initialSelectedSkillIds?: string[];

  /** Callback invoked when the user toggles a knowledge base selection. */
  onKnowledgebaseChange?: (kbIds: string[]) => void;

  /** Assistant ID bound to the chat, if any, to disable @ mentions. */
  activeChatAssistantId?: string | null;

  /** If true, allows triggering assistant mentions (@). */
  canMentionAssistant?: boolean;

  /** ID of the project the chat belongs to, for prompt scoping. */
  projectId?: string | null;

  /** ID of the assistant the chat is bound to, for prompt scoping. */
  assistantId?: string | null;

  /** Global prompt mode for this scope. */
  promptMode?: "all" | "none" | "specific";

  /** Allowed global prompt IDs when promptMode is 'specific'. */
  promptIds?: string[];

  /** Skill mode for this scope ('dynamic' | 'none' | 'specific'). */
  skillMode?: "dynamic" | "none" | "specific";

  /** Allowed specific skill IDs when skillMode is 'specific'. */
  skillIds?: string[];

  /** Custom label for the submit button (defaults to "Send" icon). */
  submitLabel?: string;

  /** Active thread messages for live context token usage calculation. */
  thread?: Message[];

  /** Optional system prompt for live context token usage calculation. */
  systemPrompt?: string;

  /** Initial subagents enabled state. */
  initialSubagentsEnabled?: boolean;

  /** Initial worker subagent model ID. */
  initialSubagentModelId?: string;

  /** Initial selected subagent IDs. */
  initialSubagentIds?: readonly string[] | string[];

  /** Initial reasoning effort level for reasoning-capable models. */
  initialReasoningEffort?: ReasoningEffort;

  /** Initial per-chat tool execution approval mode. */
  initialApprovalMode?: ApprovalMode;

  /** Optional custom class name applied to container. */
  className?: string;

  /** Optional custom placeholder for textarea. */
  placeholder?: string;

  /** Optional accessible label for the textarea. */
  textareaAriaLabel?: string;

  /**
   * When true, hides attachments, tools, KB, skills, mentions, and subagent controls
   * while keeping model, reasoning, approval mode, context pill, and send/stop.
   */
  minimalMode?: boolean;

  /** Internal tool IDs to hide from the tool picker (e.g. canvas/interactive UI in narrow sidebars). */
  excludedInternalToolIds?: readonly string[];

  /** Callback invoked when composer model, tool, KB, skill, or subagent selections change. */
  onSelectionsChange?: (selections: ChatComposerSelections) => void;
}

const EMPTY_MESSAGES: Message[] = [];

/**
 * Resolves input defaults.
 *
 * @param props - Target props
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveInputDefaults(props: ChatInputProps) {
  return {
    initialValue: props.initialValue ?? "",
    canMentionAssistant: props.canMentionAssistant ?? true,
    thread: props.thread ?? EMPTY_MESSAGES,
  };
}

/**
 * Resolves container class name.
 *
 * @param isDragging - Target is dragging
 * @param className - Optional additional class names
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveContainerClassName(
  isDragging: boolean,
  className?: string,
): string {
  const base =
    "relative mx-auto w-full max-w-4xl rounded-2xl border bg-background px-3 py-2 shadow-sm transition-colors md:mb-4 md:bg-muted/30";
  const stateClass = isDragging
    ? `${base} bg-primary/5 ring-2 ring-primary`
    : base;
  return cn(stateClass, className);
}

/**
 * Resolves input placeholder.
 *
 * @param hasNoModels - Target has no models
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveInputPlaceholder(
  hasNoModels: boolean,
  hasActions?: boolean,
): string {
  if (hasNoModels) return "Set up a provider to start chatting...";
  return hasActions
    ? "Ask anything... Use / for skills, prompts, agents, knowledgebases, and actions"
    : "Ask anything... Use / for skills, prompts, agents, and knowledgebases";
}

/**
 * Automatically decides whether mention menu should open upwards or downwards
 * based on available space above the chat input container.
 *
 * @param containerRef - Ref to the chat input container element.
 * @param isOpen - Whether the mention menu is actively opened.
 * @returns "top" to open upwards, "bottom" to open downwards.
 * @author Maruf Bepary
 */
function useMentionPlacement(
  containerRef?: React.RefObject<HTMLDivElement | null>,
  isOpen?: boolean,
): "top" | "bottom" {
  const [placement, setPlacement] = useState<"top" | "bottom">("top");

  useEffect(() => {
    if (!isOpen || !containerRef?.current) return;
    const update = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      // When fewer than 320px of clearance above the input, open downwards
      setPlacement(rect.top < 320 ? "bottom" : "top");
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [isOpen, containerRef]);

  return placement;
}

/**
 * Renders the chat input mention commands component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function ChatInputMentionCommands(props: {
  openTrigger: MentionTrigger | null;
  typeFilter?: MentionTypeFilter | null;
  filteredItems: MentionItem[];
  selectedIndex: number;
  onSelect: (item: MentionItem) => void;
  onClose: () => void;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const placement = useMentionPlacement(
    props.containerRef,
    Boolean(props.openTrigger),
  );

  if (!props.openTrigger) return null;

  return (
    <MentionCommands
      items={props.filteredItems}
      trigger={props.openTrigger}
      typeFilter={props.typeFilter}
      selectedIndex={props.selectedIndex}
      onSelect={props.onSelect}
      onClose={props.onClose}
      className={cn(
        "absolute left-0 z-50",
        placement === "bottom" ? "top-full mt-2" : "bottom-full mb-2",
      )}
    />
  );
}

/**
 * Comprehensive message input component with file upload, model selection,
 * MCP tools, knowledgebases, and agent skills.
 *
 * @author Maruf Bepary
 */
export const ChatInput = memo(function ChatInput(props: ChatInputProps) {
  const isMinimal = props.minimalMode ?? false;
  const defaults = resolveInputDefaults(props);
  const seededReasoningEffort = props.initialReasoningEffort ?? "medium";
  const [input, setInput] = useState(defaults.initialValue);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(
    seededReasoningEffort,
  );
  const lastReasoningSeedRef = useRef(seededReasoningEffort);
  useEffect(() => {
    if (seededReasoningEffort !== lastReasoningSeedRef.current) {
      lastReasoningSeedRef.current = seededReasoningEffort;
      setReasoningEffort(seededReasoningEffort);
    }
  }, [seededReasoningEffort]);
  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveProps = useMemo(
    () =>
      isMinimal
        ? {
            ...props,
            onSend: (
              content: string,
              _attachments: Attachment[],
              model: string,
              _selectedServerIds: string[],
              _selectedTools: string[],
              selectedPromptId?: string | string[],
              selectedAssistantId?: string,
              _selectedKnowledgebases?: string[],
              _selectedSkillIds?: string[],
              _subagentsEnabled?: boolean,
              subagentModelId?: string,
              reasoningEffortArg?: ReasoningEffort,
              _subagentIds?: string[],
              approvalMode?: ApprovalMode,
              onOptimisticMessage?: () => void,
            ) =>
              props.onSend(
                content,
                [],
                model,
                [],
                [],
                selectedPromptId,
                selectedAssistantId,
                [],
                [],
                false,
                subagentModelId,
                reasoningEffortArg,
                [],
                approvalMode,
                onOptimisticMessage,
              ),
          }
        : props,
    [isMinimal, props],
  );

  const services = useChatInputServices(props.initialModelId);
  const interaction = useChatInteraction({
    props: effectiveProps,
    services,
    input,
    setInput,
    textareaRef,
    canMentionAssistant: defaults.canMentionAssistant,
    reasoningEffort,
  });

  const { onSelectionsChange } = props;
  useEffect(() => {
    if (!onSelectionsChange) return;
    onSelectionsChange({
      modelId: services.modelId,
      serverIds: services.supportsTools
        ? Array.from(interaction.selections.selectedServerIds)
        : [],
      selectedTools: services.supportsTools
        ? Array.from(interaction.selections.selectedTools)
        : [],
      kbIds: Array.from(interaction.selections.selectedKbs),
      skillIds: Array.from(interaction.selections.selectedSkills),
      subagentsEnabled: interaction.selections.subagentsEnabled,
      subagentModelId: interaction.selections.subagentModelId,
      subagentIds: interaction.selections.selectedSubagentIds,
      reasoningEffort,
      approvalMode: interaction.selections.approvalMode,
    });
  }, [
    onSelectionsChange,
    services.supportsTools,
    services.modelId,
    interaction.selections.selectedServerIds,
    interaction.selections.selectedTools,
    interaction.selections.selectedKbs,
    interaction.selections.selectedSkills,
    interaction.selections.subagentsEnabled,
    interaction.selections.subagentModelId,
    interaction.selections.selectedSubagentIds,
    reasoningEffort,
    interaction.selections.approvalMode,
  ]);

  const defaultServers = useMemo(
    () => services.mcpServers.filter((s) => s.enabled),
    [services.mcpServers],
  );
  const servers = props.servers ?? defaultServers;

  const filteredMcpPrompts = useMemo(
    () =>
      services.mcpPrompts.filter((p) =>
        interaction.selections.selectedServerIds.has(p.serverId),
      ),
    [services.mcpPrompts, interaction.selections.selectedServerIds],
  );

  const handleCompact = useCallback(() => {
    props.onCompact?.(services.modelId);
  }, [props.onCompact, services.modelId]);

  const accessiblePrompts = useMemo(
    () =>
      filterAccessiblePrompts(services.prompts, interaction.promptScopeContext),
    [services.prompts, interaction.promptScopeContext],
  );

  const accessibleSkills = useMemo(
    () =>
      filterAccessibleSkills(services.skills, interaction.skillScopeContext),
    [services.skills, interaction.skillScopeContext],
  );

  const inlineMentionTokens = useMemo(
    () =>
      isMinimal
        ? []
        : buildInlineMentionTokens({
            assistant: interaction.mentions.selectedAssistant,
            prompts: interaction.mentions.selectedPrompts,
            skills: Array.from(interaction.selections.selectedSkills)
              .map((skillId) =>
                accessibleSkills.find(
                  (s) => s.id === skillId || s.name === skillId,
                ),
              )
              .filter((s): s is (typeof accessibleSkills)[number] =>
                Boolean(s),
              ),
            knowledgebases: Array.from(interaction.selections.selectedKbs)
              .map((kbId) => services.knowledgebases.find((k) => k.id === kbId))
              .filter((k): k is (typeof services.knowledgebases)[number] =>
                Boolean(k),
              ),
            attachments: interaction.mentionableAttachments,
          }),
    [
      isMinimal,
      interaction.mentions.selectedAssistant,
      interaction.mentions.selectedPrompts,
      interaction.selections.selectedSkills,
      accessibleSkills,
      interaction.selections.selectedKbs,
      services.knowledgebases,
      interaction.mentionableAttachments,
    ],
  );

  const containerClass = resolveContainerClassName(
    interaction.attachments.isDragging,
    props.className,
  );
  const inputPlaceholder =
    props.placeholder ??
    resolveInputPlaceholder(services.hasNoModels, Boolean(props.onCompact));

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Message input"
      className={containerClass}
      onDragOver={
        isMinimal ? undefined : interaction.attachments.handleDragOver
      }
      onDragLeave={
        isMinimal ? undefined : interaction.attachments.handleDragLeave
      }
      onDrop={isMinimal ? undefined : interaction.attachments.handleDrop}
    >
      {!isMinimal && (
        <ChatInputMentionCommands
          openTrigger={interaction.mentions.openTrigger}
          typeFilter={interaction.mentions.typeFilter}
          filteredItems={interaction.mentions.filteredItems}
          selectedIndex={interaction.mentions.selectedIndex}
          onSelect={interaction.mentions.handleSelect}
          onClose={interaction.handleCloseMentions}
          containerRef={containerRef}
        />
      )}

      {!isMinimal && (
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          multiple
          accept={CHAT_ATTACHMENT_ACCEPT}
          onChange={interaction.attachments.handleFileInputChange}
        />
      )}

      {!isMinimal && (
        <ActiveSelectionChips
          selectedAssistant={interaction.mentions.selectedAssistant}
          selectedPrompts={interaction.mentions.selectedPrompts}
          selectedKbs={interaction.selections.selectedKbs}
          knowledgebases={services.knowledgebases}
          selectedSkills={interaction.selections.selectedSkills}
          skills={accessibleSkills}
          onRemoveAssistant={interaction.handleRemoveAssistant}
          onRemovePrompt={interaction.prompts.handleRemovePrompt}
          onRemoveKb={interaction.selections.handleRemoveKb}
          onRemoveSkill={interaction.selections.handleRemoveSkill}
        />
      )}

      <ModelCapabilityBanner hasNoModels={services.hasNoModels} />

      {!isMinimal && (
        <ChatInputAttachmentList
          attachments={interaction.attachments.attachments}
          supportsVision={services.supportsVision}
          onRemove={interaction.attachments.removeAttachment}
        />
      )}

      <InlineMentionTextarea
        ref={textareaRef}
        value={input}
        mentionTokens={inlineMentionTokens}
        onChange={interaction.mentions.handleInputChange}
        onKeyDown={interaction.submit.handleKeyDown}
        placeholder={inputPlaceholder}
        aria-label={
          props.textareaAriaLabel ??
          (props.submitLabel ? "Edit message" : "Chat message")
        }
        rows={2}
        disabled={services.hasNoModels}
      />

      <ChatInputToolbar
        isMobile={services.isMobile}
        hasNoModels={services.hasNoModels}
        servers={servers}
        fileInputRef={fileInputRef}
        selectedServerIds={interaction.selections.selectedServerIds}
        selectedTools={interaction.selections.selectedTools}
        toggleTool={interaction.selections.toggleTool}
        handleBulkSelect={interaction.selections.handleBulkSelect}
        knowledgebases={services.knowledgebases}
        selectedKbs={interaction.selections.selectedKbs}
        handleToggleKb={interaction.selections.handleToggleKb}
        skills={accessibleSkills}
        selectedSkills={interaction.selections.selectedSkills}
        handleToggleSkill={interaction.selections.handleToggleSkill}
        prompts={accessiblePrompts}
        mcpPrompts={filteredMcpPrompts}
        selectedPromptIds={interaction.prompts.selectedPromptIds}
        handleTogglePrompt={interaction.prompts.handleTogglePrompt}
        handleClearPrompts={interaction.prompts.handleClearPrompts}
        supportsVision={services.supportsVision}
        supportsTools={services.supportsTools}
        excludedInternalToolIds={props.excludedInternalToolIds}
        subagentsEnabled={interaction.selections.subagentsEnabled}
        handleOpenSubagents={interaction.handleOpenSubagents}
        modelId={services.modelId}
        setModelId={services.setModelId}
        thread={defaults.thread}
        selectedModelObj={services.selectedModelObj}
        input={input}
        attachments={interaction.attachments.attachments}
        systemPrompt={props.systemPrompt}
        projectId={props.projectId}
        selectedSkillTokens={interaction.selectedSkillTokens}
        availableSkillCount={interaction.availableSkillCount}
        onCompact={props.onCompact ? handleCompact : undefined}
        isCompacting={props.isCompacting}
        canCompact={interaction.canCompact}
        onCancel={props.onCancel}
        isLoading={props.isLoading}
        onStop={props.onStop}
        onSend={interaction.submit.handleSend}
        submitLabel={props.submitLabel}
        isSendDisabled={interaction.isSendDisabled}
        reasoningEffort={reasoningEffort}
        onReasoningEffortChange={setReasoningEffort}
        approvalMode={interaction.selections.approvalMode}
        onToggleApprovalMode={interaction.selections.toggleApprovalMode}
        minimalMode={isMinimal}
      />

      {!isMinimal && (
        <SubagentConfigDialog
          open={interaction.selections.isSubagentDialogOpen}
          onOpenChange={interaction.selections.setIsSubagentDialogOpen}
          subagentsEnabled={interaction.selections.subagentsEnabled}
          onToggleSubagents={interaction.selections.setSubagentsEnabled}
          subagentModelId={interaction.selections.subagentModelId}
          onSubagentModelChange={interaction.selections.setSubagentModelId}
          selectedSubagentIds={interaction.selections.selectedSubagentIds}
          onToggleSubagentId={interaction.selections.handleToggleSubagentId}
          onSelectSubagentIds={interaction.selections.handleSelectSubagentIds}
          excludeAgentId={
            props.activeChatAssistantId ??
            interaction.mentions.selectedAssistant?.id ??
            undefined
          }
        />
      )}
    </div>
  );
});
