import type { FilterNodeData } from "@/types/workflows/workflow";

/** Props for {@link FilterConfig}. */
export interface FilterConfigProps {
  data: FilterNodeData;
  onChange: (updates: Partial<FilterNodeData>) => void;
}
