import type { AiModelRow } from "@/types/provider/ai-model-row";

/**
 * Represents model table modals props.
 *
 * @author Maruf Bepary
 */
export type ModelTableModalsProps = {
  modelToDelete: AiModelRow | null;
  onCloseDeleteModel: () => void;
  isModelDeleteLoading: boolean;
  onConfirmDeleteModel: () => Promise<void>;
  isBulkDeleteConfirmOpen: boolean;
  onCloseBulkDelete: () => void;
  selectedCount: number;
  isBulkDeleteLoading: boolean;
  onConfirmBulkDelete: () => Promise<void>;
};
