/**
 * Props for the EntityCardActions component.
 */
export interface EntityCardActionsProps {
  detailUrl: string;
  openLabel: string;
  deleteLabel: string;
  confirmTitle: string;
  confirmDescription: string;
  onConfirmDelete: () => Promise<void> | void;
  isDeleting?: boolean;
  confirmLabel?: string;
  confirmLoadingLabel?: string;
}
