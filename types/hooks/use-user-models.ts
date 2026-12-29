import type { AppError } from "@/types/error/app-error";
import type { AiModelWithProvider } from "@/types/provider/ai-model-with-provider";
import type { ReasoningEffortFormat } from "@/types/schemas/providers/provider-registry";

/**
 * Normalized model option formatted for selection menus and forms.
 *
 * @author Maruf Bepary
 */
export type UserModelOption = {
  id: string;
  modelId: string;
  label: string;
  providerName: string;
  providerId: string;
  modelType: "chat" | "embedding" | "both";
  contextWindow: number;
  embeddingDimensions: number | null;
  capTools: boolean;
  capVision: boolean;
  capReasoning: boolean;
  capStructuredOutput: boolean;
  reasoningEffortFormat: ReasoningEffortFormat;
  modelOptions?: string | null;
  isEnabled: boolean;
  providerIsEnabled: boolean;
};

/**
 * Return shape of the useUserModels hook containing filtered options and raw models.
 *
 * @author Maruf Bepary
 */
export type UseUserModelsResult = {
  models: UserModelOption[];
  rawModels: AiModelWithProvider[];
  isLoading: boolean;
  error: string | null;
  errorDetails: AppError | null;
  isStale: boolean;
  refresh: () => Promise<void>;
  invalidate: () => void;
};
