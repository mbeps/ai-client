import type { LucideIcon } from "lucide-react";
import type React from "react";

/**
 * Represents picker dialog props.
 *
 * @author Maruf Bepary
 */
export interface PickerDialogProps {
  /** Controlled open state */
  open?: boolean;
  /** Callback fired when open state changes */
  onOpenChange?: (open: boolean) => void;
  /** Custom trigger element */
  trigger?: React.ReactNode;

  /** Header title */
  title: string;
  /** Header description for screen readers */
  description?: string;

  /** Flag indicating whether the list is empty */
  isEmpty?: boolean;
  /** Icon shown in empty state */
  emptyIcon?: LucideIcon;
  /** Title text shown in empty state */
  emptyTitle?: string;
  /** Action link shown in empty state */
  emptyAction?: {
    label: string;
    href: string;
  };

  /** Management link shown on the bottom left */
  manageAction?: {
    label: string;
    href: string;
  };

  /** Optional action buttons placed before Dismiss */
  extraActions?: React.ReactNode;

  /** Dialog content body */
  children?: React.ReactNode;
}
