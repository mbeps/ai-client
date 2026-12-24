import type { ReasoningEffortFormat } from "@/types/schemas/providers/provider-registry";

/**
 * Represents model capability item.
 *
 * @author Maruf Bepary
 */
export interface ModelCapabilityItem {
  id?: string;
  modelId: string;
  name?: string;
  capVision?: boolean;
  capTools?: boolean;
  capReasoning?: boolean;
  reasoningEffortFormat?: ReasoningEffortFormat;
  modelOptions?: string | null;
}
