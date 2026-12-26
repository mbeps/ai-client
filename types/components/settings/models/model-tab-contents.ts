import type { MODEL_TYPES } from "@/components/settings/models/model-tab-contents";
import type { ReasoningEffortFormat } from "@/types/schemas/providers/provider-registry";

/** Supported AI model categories derived from the editor tab list. */
export type ModelType = (typeof MODEL_TYPES)[number];

/** Controlled form state for editing an AI model entry. */
export type ModelFormState = {
  providerId: string;
  modelId: string;
  label: string;
  modelType: ModelType;
  contextWindow: string;
  embeddingDimensions: string;
  capTools: boolean;
  capVision: boolean;
  capReasoning: boolean;
  capStructuredOutput: boolean;
  reasoningEffortFormat: ReasoningEffortFormat;
  modelOptions: string;
  isEnabled: boolean;
};
