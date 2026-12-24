import type { LucideIcon } from "lucide-react";

export interface SourceVisualMeta {
  label: string;
  shortLabel: string;
  color: string;
  icon: LucideIcon;
  description: string;
}

export interface CategoryVisualMeta {
  label: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}

export interface EntityVisualMeta {
  label: string;
  singularLabel: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}
