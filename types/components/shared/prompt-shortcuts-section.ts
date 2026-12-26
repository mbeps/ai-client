import type { PromptMode } from "@/types/prompt/prompt";
/** Props for the prompt shortcuts configuration section on agent and project forms. */
export interface PromptShortcutsSectionProps {
  kind: PromptOwnerKind;
  /** Owner id; omitted while creating, which hides the owner's shortcut list. */
  ownerId?: string;
  promptMode?: PromptMode;
  onPromptModeChange?: (mode: PromptMode) => void;
  selectedPromptIds?: Set<string>;
  onTogglePromptId?: (id: string) => void;
  onSelectPromptIds?: (ids: Set<string>) => void;
  /** Read-only view: locks the mode cards and hides the owner's shortcut list. */
  disabled?: boolean;
}

/** Entity kinds that own prompt shortcuts and a global-prompt access mode. */
export type PromptOwnerKind = "agent" | "project";
