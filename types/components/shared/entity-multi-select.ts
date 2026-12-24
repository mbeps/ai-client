export interface EntitySelectItem {
  id: string;
  name: string;
  description?: string | null;
}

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
