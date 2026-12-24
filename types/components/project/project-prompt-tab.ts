import type { PromptMode } from "@/types/prompt/prompt";
/**
 * Represents project prompt tab props.
 *
 * @author Maruf Bepary
 */
export interface ProjectPromptTabProps {
  projectId?: string;
  globalPrompt: string;
  onGlobalPromptChange: (value: string) => void;
  promptMode?: PromptMode;
  onPromptModeChange?: (mode: PromptMode) => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
}
