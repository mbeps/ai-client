import type { LucideIcon } from "lucide-react";

/**
 * Option item rendered by {@link SelectionModeCards}.
 */
export interface SelectionModeOption<T extends string> {
  value: T;
  title: string;
  description: string;
  icon: LucideIcon;
}

/**
 * Props for {@link SelectionModeCards}.
 */
export interface SelectionModeCardsProps<T extends string> {
  options: readonly SelectionModeOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}
