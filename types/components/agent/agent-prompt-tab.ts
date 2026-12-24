import type { PromptMode } from "@/types/prompt/prompt";
/**
 * Props for the AgentPromptTab component.
 */
export interface AgentPromptTabProps {
  agentId?: string;
  prompt: string;
  onPromptChange: (value: string) => void;
  subagentPrompt: string;
  onSubagentPromptChange: (value: string) => void;
  promptMode?: PromptMode;
  onPromptModeChange?: (mode: PromptMode) => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
}
