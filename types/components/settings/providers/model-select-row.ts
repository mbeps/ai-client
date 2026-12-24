/**
 * Represents a selectable model entry in a default model picker row.
 *
 * @author Maruf Bepary
 */
export type ModelItem = {
  id: string;
  label: string;
  providerName: string;
};

/**
 * Props for a single default model selector row.
 *
 * @author Maruf Bepary
 */
export type ModelSelectRowProps = {
  title: string;
  description: string;
  items: ModelItem[];
  value: ModelItem | null;
  placeholder: string;
  emptyText: string;
  disabled: boolean;
  onSelect: (item: ModelItem) => void;
};
