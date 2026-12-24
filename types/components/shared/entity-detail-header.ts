import type { ReactNode } from "react";

/**
 * Represents entity detail header props.
 *
 * @author Maruf Bepary
 */
export interface EntityDetailHeaderProps {
  /** Icon displayed inside the avatar circle */
  icon: ReactNode;
  /** Primary title of the entity */
  title: string;
  /** Optional description text */
  description?: string | null;
  /** Action button or elements rendered on the right */
  action?: ReactNode;
  /** Label for a primary action button if action slot is not custom */
  actionLabel?: string;
  /** Leading icon for the primary action button */
  actionIcon?: ReactNode;
  /** Click handler for the primary action button */
  onAction?: () => void;
}
