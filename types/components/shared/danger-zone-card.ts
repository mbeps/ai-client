import type { ReactNode } from "react";

/**
 * Represents danger zone card props.
 *
 * @author Maruf Bepary
 */
export interface DangerZoneCardProps {
  /** Title for the danger zone section. Defaults to "Danger Zone" */
  title?: string;
  /** Description of the danger zone section. Defaults to standard message */
  description?: string;
  /** Detailed explanation of the consequences of deletion */
  consequences: ReactNode;
  /** Label for the delete action button. Defaults to "Delete" */
  buttonLabel?: string;
  /** Title for the confirmation dialog */
  confirmTitle: string;
  /** Description for the confirmation dialog */
  confirmDescription: string;
  /** Custom label for confirmation action button in dialog. Defaults to "Delete" */
  confirmLabel?: string;
  /** Custom loading text for confirmation action button in dialog. Defaults to "Deleting..." */
  confirmLoadingLabel?: string;
  /** Callback fired when deletion is confirmed in the dialog */
  onDelete: () => Promise<void> | void;
  /** Whether the delete action is currently processing */
  isDeleting?: boolean;
  /** Whether the delete button is disabled */
  disabled?: boolean;
}
