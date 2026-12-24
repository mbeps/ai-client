import type { Attachment } from "@/types/attachment/attachment";
import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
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
