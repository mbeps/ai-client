import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";

/** Props for {@link WorkflowConfigTab}. */
export interface WorkflowConfigTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  modelId: string;
  onModelIdChange: (modelId: string) => void;
  reasoningEffort?: ReasoningEffort | null;
  onReasoningEffortChange?: (effort: ReasoningEffort | null) => void;
  requiresFileUpload: boolean;
  onRequiresFileUploadChange: (requires: boolean) => void;
}
