import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";

/**
 * Props for the AgentSettingsTab component.
 */
export interface AgentSettingsTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  modelId: string | null;
  onModelIdChange: (value: string | null) => void;
  reasoningEffort?: ReasoningEffort | null;
  onReasoningEffortChange?: (value: ReasoningEffort | null) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
}
