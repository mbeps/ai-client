import type { AiModelRow } from "@/types/provider/ai-model-row";

/**
 * Represents model table row props.
 *
 * @author Maruf Bepary
 */
export type ModelTableRowProps = {
  model: AiModelRow;
  providerName: string;
  isSelected: boolean;
  isBusy: boolean;
  onToggleSelect: (id: string) => void;
  onToggleEnabled: (model: AiModelRow, checked: boolean) => void;
  onDelete: (model: AiModelRow) => void;
};
