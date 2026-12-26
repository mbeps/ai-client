import type { LucideIcon } from "lucide-react";

/** Visual metadata (label, color, icon, description) for a storage source. */
export interface SourceVisualMeta {
  label: string;
  shortLabel: string;
  color: string;
  icon: LucideIcon;
  description: string;
}

/** Visual metadata (label, color, icon, tint class) for a storage file category. */
export interface CategoryVisualMeta {
  label: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}

/** Visual metadata (labels, color, icon, tint class) for a storage entity group. */
export interface EntityVisualMeta {
  label: string;
  singularLabel: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}
