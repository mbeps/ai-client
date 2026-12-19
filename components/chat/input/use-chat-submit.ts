import { useCallback, useRef } from "react";
import type { MentionPromptItem } from "@/hooks/chat/use-mention-commands";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Attachment } from "@/types/attachment/attachment";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents use chat submit options.
 *
 * @author Maruf Bepary
 */
export interface UseChatSubmitOptions {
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
  isLoading?: boolean;
  isSendDisabled: boolean;
  supportsTools: boolean;
  selectedTools: Set<string>;
  selectedServerIds: Set<string>;
  promptList: MentionPromptItem[];
  input: string;
  setInput: (val: string) => void;
  attachments: Attachment[];
  clearAttachments: () => void;
  handleClearPrompts: () => void;
  setSelectedAssistant: (assistant: null) => void;
  clearSelectedSkills: () => void;
  modelId: string;
  selectedAssistant?: { id: string } | null;
  selectedKbs: Set<string>;
  selectedSkills: Set<string>;
  subagentsEnabled: boolean;
  subagentModelId?: string;
  selectedSubagentIds: string[];
  reasoningEffort?: ReasoningEffort;
  approvalMode?: ApprovalMode;
  handleCommandKeyDown: (e: React.KeyboardEvent) => boolean;
}

/**
 * Handles enter key presses and submission dispatching for the chat input form.
 *
 * @param options - Target options
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useChatSubmit(options: UseChatSubmitOptions) {
  const {
    onSend,
    isLoading,
    isSendDisabled,
    supportsTools,
    selectedTools,
    selectedServerIds,
    promptList,
    input,
    setInput,
    attachments,
    clearAttachments,
    handleClearPrompts,
    setSelectedAssistant,
    clearSelectedSkills,
    modelId,
    selectedAssistant,
    selectedKbs,
    selectedSkills,
    subagentsEnabled,
    subagentModelId,
    selectedSubagentIds,
    reasoningEffort,
    approvalMode,
    handleCommandKeyDown,
  } = options;

  const isSubmittingRef = useRef(false);
  const inputRef = useRef(input);
  inputRef.current = input;

  const handleSend = useCallback(async () => {
    if (isLoading || isSendDisabled || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    const submittedInput = input;
    const effectiveTools = supportsTools ? Array.from(selectedTools) : [];
    const effectiveServerIds = supportsTools
      ? Array.from(selectedServerIds)
      : [];
    const promptIds = promptList.map((p) => p.id);
    const promptPayload = promptIds.length > 0 ? promptIds : undefined;

    let clearedOptimistically = false;
    const clearSubmittedInput = () => {
      if (inputRef.current === submittedInput) {
        inputRef.current = "";
        setInput("");
        clearedOptimistically = true;
      }
    };
    const restoreSubmittedInput = () => {
      if (clearedOptimistically && inputRef.current === "") {
        inputRef.current = submittedInput;
        setInput(submittedInput);
      }
    };

    try {
      const result = await onSend(
        submittedInput,
        attachments,
        modelId,
        effectiveServerIds,
        effectiveTools,
        promptPayload,
        selectedAssistant?.id,
        Array.from(selectedKbs),
        Array.from(selectedSkills),
        subagentsEnabled,
        subagentModelId,
        reasoningEffort,
        selectedSubagentIds,
        approvalMode,
        clearSubmittedInput,
      );
      if (result === false) {
        restoreSubmittedInput();
        return;
      }

      if (!clearedOptimistically) clearSubmittedInput();
      clearAttachments();
      handleClearPrompts();
      setSelectedAssistant(null);
      clearSelectedSkills();
    } catch {
      restoreSubmittedInput();
      // Preserve composer draft and selections when submission fails.
    } finally {
      isSubmittingRef.current = false;
    }
  }, [
    isLoading,
    isSendDisabled,
    supportsTools,
    selectedTools,
    selectedServerIds,
    promptList,
    onSend,
    input,
    attachments,
    modelId,
    selectedAssistant,
    selectedKbs,
    selectedSkills,
    subagentsEnabled,
    subagentModelId,
    selectedSubagentIds,
    reasoningEffort,
    approvalMode,
    setInput,
    clearAttachments,
    handleClearPrompts,
    setSelectedAssistant,
    clearSelectedSkills,
  ]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const wasCommandHandled = handleCommandKeyDown(e);
      if (wasCommandHandled) return;

      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
        e.preventDefault();
        void handleSend();
      }
    },
    [handleCommandKeyDown, handleSend],
  );

  return { handleSend, handleKeyDown };
}
