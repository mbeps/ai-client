import type { MODEL_TYPES } from "@/components/settings/models/model-tab-contents";
import type { ReasoningEffortFormat } from "@/types/schemas/providers/provider-registry";

export type ModelType = (typeof MODEL_TYPES)[number];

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
