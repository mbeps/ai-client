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
  hideDelete?: boolean;
  confirmLabel?: string;
  confirmLoadingLabel?: string;
}
