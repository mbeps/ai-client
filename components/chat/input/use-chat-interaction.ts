import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { useChatAttachments } from "@/components/chat/input/use-chat-attachments";
import { useChatInputSelections } from "@/components/chat/input/use-chat-input-selections";
import type { useChatInputServices } from "@/components/chat/input/use-chat-input-services";
import { useChatPromptSelection } from "@/components/chat/input/use-chat-prompt-selection";
import { useChatSubmit } from "@/components/chat/input/use-chat-submit";
import {
  type MentionActionItem,
  type MentionAttachmentItem,
  useMentionCommands,
} from "@/hooks/chat/use-mention-commands";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { sliceThreadFromLatestCompaction } from "@/lib/chat/slice-thread-from-compaction";
import { ERROR_CODE } from "@/lib/error/error-code";
import { filterAccessibleSkills } from "@/lib/skills/filter-accessible-skills";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Skill } from "@/types/skill/skill";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat interaction props.
 *
 * @author Maruf Bepary
 */
export interface ChatInteractionProps {
  thread?: import("@/types/message/message").Message[];
  onCompact?: (modelId?: string) => void | Promise<void>;
  chatId?: string;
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
  ) => unknown;
  isLoading?: boolean;
  servers?: (McpServer | PublicMcpServer)[];
  initialAttachments?: Attachment[];
  initialSelectedServerIds?: string[];
  initialSelectedTools?: readonly string[] | string[];
  initialSelectedPromptId?: string | string[];
  initialSelectedAssistantId?: string;
  initialSelectedKbs?: string[];
  initialSelectedSkillIds?: string[];
  initialReasoningEffort?: ReasoningEffort;
  onKnowledgebaseChange?: (kbIds: string[]) => void;
  activeChatAssistantId?: string | null;
  initialSubagentsEnabled?: boolean;
  initialSubagentModelId?: string;
  initialSubagentIds?: readonly string[] | string[];
  initialApprovalMode?: ApprovalMode;
  projectId?: string | null;
  assistantId?: string | null;
  promptMode?: "all" | "none" | "specific";
  promptIds?: string[];
  skillMode?: "dynamic" | "none" | "specific";
  skillIds?: string[];
}

/**
 * Calculates skill tokens.
 *
 * @param skills - Target skills
 * @param selectedSkills - Target selected skills
 * @param supportsTools - Target supports tools
 * @returns The resolved result
 * @author Maruf Bepary
 */
function calculateSkillTokens(
  accessibleSkills: Skill[],
  selectedSkills: Set<string>,
  supportsTools: boolean,
  skillMode?: "dynamic" | "none" | "specific",
): { selectedSkillTokens: number; availableSkillCount: number } {
  if (skillMode === "none") {
    return { selectedSkillTokens: 0, availableSkillCount: 0 };
  }
  let injected = 0;
  let unselectedCount = 0;
  for (const skill of accessibleSkills) {
    if (!selectedSkills.has(skill.id)) {
      unselectedCount += 1;
      continue;
    }
    injected += estimateTokens(skill.content);
    if (skill.files) {
      for (const f of skill.files) {
        injected += estimateTokens(f.content);
      }
    }
  }
  const catalog = supportsTools ? unselectedCount : 0;
  return { selectedSkillTokens: injected, availableSkillCount: catalog };
}

/**
 * Checks whether sending is disabled.
 *
 * @param hasNoModels - Whether no models are configured
 * @param isModelsLoading - Whether models are still loading
 * @param input - Current text input
 * @param attachmentsCount - Number of staged attachments
 * @param hasPrompts - Whether slash/MCP prompts are attached
 * @returns True when sending should be disabled
 * @author Maruf Bepary
 */
function checkIsSendDisabled(
  hasNoModels: boolean,
  isModelsLoading: boolean,
  input: string,
  attachmentsCount: number,
  hasPrompts: boolean,
): boolean {
  if (hasNoModels || isModelsLoading) return true;
  return !input.trim() && attachmentsCount === 0 && !hasPrompts;
}

/**
 * Represents use chat interaction options.
 *
 * @author Maruf Bepary
 */
export interface UseChatInteractionOptions {
  props: ChatInteractionProps;
  services: ReturnType<typeof useChatInputServices>;
  input: string;
  setInput: (val: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  canMentionAssistant: boolean;
  reasoningEffort?: ReasoningEffort;
}

/**
 * Manages attachments, tool selections, mention commands, and send dispatching for ChatInput.
 *
 * @param options - Target options
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useChatInteraction(options: UseChatInteractionOptions) {
  const { props, services, input, setInput, textareaRef, canMentionAssistant } =
    options;

  const handleVisionUnsupported = useCallback(
    () =>
      services.handleApiError({
        code: ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED,
        message:
          "The selected model does not support image analysis. Please switch to a vision-enabled model.",
      }),
    [services.handleApiError],
  );

  const attachments = useChatAttachments({
    initialAttachments: props.initialAttachments,
    supportsVision: services.supportsVision,
    onVisionUnsupported: handleVisionUnsupported,
  });

  const selections = useChatInputSelections(props);

  const skillScopeContext = useMemo(
    () => ({
      projectId: props.projectId,
      agentId: props.assistantId,
      skillMode: props.skillMode,
      skillIds: props.skillIds,
    }),
    [props.projectId, props.assistantId, props.skillMode, props.skillIds],
  );

  const accessibleSkills = useMemo(
    () => filterAccessibleSkills(services.skills, skillScopeContext),
    [services.skills, skillScopeContext],
  );

  const { selectedSkillTokens, availableSkillCount } = useMemo(
    () =>
      calculateSkillTokens(
        accessibleSkills,
        selections.selectedSkills,
        services.supportsTools,
        props.skillMode,
      ),
    [
      accessibleSkills,
      selections.selectedSkills,
      services.supportsTools,
      props.skillMode,
    ],
  );

  const promptScopeContext = useMemo(
    () => ({
      projectId: props.projectId,
      agentId: props.assistantId,
      promptMode: props.promptMode,
      allowedPromptIds: props.promptIds,
    }),
    [props.projectId, props.assistantId, props.promptMode, props.promptIds],
  );

  const canCompact = useMemo(
    () =>
      Boolean(props.onCompact) &&
      !props.isLoading &&
      sliceThreadFromLatestCompaction(props.thread ?? []).activeMessages
        .length >= 2,
    [props.onCompact, props.isLoading, props.thread],
  );

  const mentionActions = useMemo<MentionActionItem[]>(
    () =>
      props.onCompact
        ? [
            {
              id: "action:compact",
              name: "compact",
              title: "Compact conversation",
              description: "Summarize older turns to free context window",
              isAction: true,
              isMcp: false,
            },
          ]
        : [],
    [props.onCompact],
  );

  const handleSelectAction = useCallback(
    (action: MentionActionItem) => {
      if (action.name === "compact") {
        if (!canCompact) {
          toast.info(
            props.isLoading
              ? "Wait for the current response to finish before compacting"
              : "Need at least 2 messages to compact",
          );
          return;
        }
        props.onCompact?.(services.modelId);
      }
    },
    [canCompact, props.isLoading, props.onCompact, services.modelId],
  );

  const mentionableAttachments = useMemo<MentionAttachmentItem[]>(() => {
    const seen = new Set<string>();
    const result: MentionAttachmentItem[] = [];

    for (const att of attachments.attachments) {
      if (seen.has(att.id)) continue;
      seen.add(att.id);
      result.push({
        ...att,
        isAttachment: true,
        isMcp: false,
        source: "current",
      });
    }

    for (const msg of props.thread ?? []) {
      for (const att of msg.attachments ?? []) {
        if (seen.has(att.id)) continue;
        seen.add(att.id);
        result.push({
          ...att,
          isAttachment: true,
          isMcp: false,
          source: "past",
        });
      }
    }

    return result;
  }, [attachments.attachments, props.thread]);

  const mentions = useMentionCommands(
    input,
    setInput,
    textareaRef,
    props.activeChatAssistantId,
    props.initialSelectedPromptId,
    props.initialSelectedAssistantId,
    canMentionAssistant,
    selections.selectedServerIds,
    selections.onMentionSkill,
    selections.onMentionKb,
    services.knowledgebases,
    promptScopeContext,
    skillScopeContext,
    mentionActions,
    handleSelectAction,
    mentionableAttachments,
  );

  const { setSubagentsEnabled, setSelectedSubagentIds } = selections;
  const restoredAssistantIdRef = useRef<string | undefined>(
    props.initialSelectedAssistantId,
  );
  const hasRestoredDelegation =
    props.initialSubagentsEnabled !== undefined ||
    props.initialSubagentIds !== undefined;

  useEffect(() => {
    const selectedAssistant = mentions.selectedAssistant;
    if (!selectedAssistant) {
      if (restoredAssistantIdRef.current !== undefined) {
        restoredAssistantIdRef.current = undefined;
      }
      return;
    }

    if (
      hasRestoredDelegation &&
      selectedAssistant.id === restoredAssistantIdRef.current
    ) {
      return;
    }

    restoredAssistantIdRef.current = undefined;
    if (selectedAssistant.subagentIds?.length) {
      setSubagentsEnabled(true);
      setSelectedSubagentIds([...selectedAssistant.subagentIds]);
    }
  }, [
    mentions.selectedAssistant,
    hasRestoredDelegation,
    setSubagentsEnabled,
    setSelectedSubagentIds,
  ]);

  const prompts = useChatPromptSelection(
    mentions.selectedPrompts,
    mentions.setSelectedPrompts,
  );

  const isSendDisabled = checkIsSendDisabled(
    services.hasNoModels,
    services.isModelsLoading,
    input,
    attachments.attachments.length,
    prompts.promptList.length > 0,
  );

  const submit = useChatSubmit({
    onSend: props.onSend,
    isLoading: props.isLoading,
    isSendDisabled,
    supportsTools: services.supportsTools,
    selectedTools: selections.selectedTools,
    selectedServerIds: selections.selectedServerIds,
    promptList: prompts.promptList,
    input,
    setInput,
    attachments: attachments.attachments,
    clearAttachments: attachments.clearAttachments,
    handleClearPrompts: prompts.handleClearPrompts,
    setSelectedAssistant: mentions.setSelectedAssistant,
    clearSelectedSkills: selections.clearSelectedSkills,
    modelId: services.modelId,
    selectedAssistant: mentions.selectedAssistant,
    selectedKbs: selections.selectedKbs,
    selectedSkills: selections.selectedSkills,
    subagentsEnabled: selections.subagentsEnabled,
    subagentModelId: selections.subagentModelId,
    selectedSubagentIds: selections.selectedSubagentIds,
    reasoningEffort: options.reasoningEffort,
    approvalMode: selections.approvalMode,
    handleCommandKeyDown: mentions.handleKeyDown,
  });

  const handleRemoveAssistant = useCallback(() => {
    mentions.setSelectedAssistant(null);
  }, [mentions.setSelectedAssistant]);

  const handleOpenSubagents = useCallback(() => {
    selections.setIsSubagentDialogOpen(true);
  }, [selections.setIsSubagentDialogOpen]);

  const handleCloseMentions = useCallback(() => {
    mentions.setOpenTrigger(null);
  }, [mentions.setOpenTrigger]);

  return {
    attachments,
    mentionableAttachments,
    selections,
    selectedSkillTokens,
    availableSkillCount,
    mentions,
    prompts,
    isSendDisabled,
    promptScopeContext,
    skillScopeContext,
    submit,
    handleRemoveAssistant,
    handleOpenSubagents,
    handleCloseMentions,
    canCompact,
  };
}
