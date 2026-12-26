/** Selectable entity option displayed in the multi-select dropdown. */
export interface EntitySelectItem {
  id: string;
  name: string;
  description?: string | null;
}

/** Props for the searchable multi-select component for workspace entities. */
export interface EntityMultiSelectProps {
  items: EntitySelectItem[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
}
