"use client";

import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import type { ModelTableModalsProps } from "@/types/components/settings/providers/model-table/model-table-modals";

/**
 * Renders the model table modals component (single and bulk delete dialogs).
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function ModelTableModals(props: ModelTableModalsProps) {
  return (
    <>
      <DeleteConfirmDialog
        isOpen={Boolean(props.modelToDelete)}
        onClose={props.onCloseDeleteModel}
        title="Delete Model"
        description={`Are you sure you want to delete "${props.modelToDelete?.label ?? props.modelToDelete?.modelId ?? props.modelToDelete?.id}"? This action cannot be undone.`}
        loading={props.isModelDeleteLoading}
        onConfirm={props.onConfirmDeleteModel}
      />

      <DeleteConfirmDialog
        isOpen={props.isBulkDeleteConfirmOpen}
        onClose={props.onCloseBulkDelete}
        title="Delete Models"
        description={`Are you sure you want to delete ${props.selectedCount} selected models? This action cannot be undone.`}
        loading={props.isBulkDeleteLoading}
        onConfirm={props.onConfirmBulkDelete}
      />
    </>
  );
}
