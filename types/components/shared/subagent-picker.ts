import type { Agent } from "@/types/agent/agent";

/**
 * Props for the SubagentPicker component.
 */
export interface SubagentPickerProps {
  agents: readonly Agent[];
  selectedIds: string[];
  onToggle: (agentId: string) => void;
  onSelectIds?: (agentIds: string[]) => void;
  excludeAgentId?: string;
  disabled?: boolean;
  emptyMessage?: string;
  defaultExpanded?: boolean;
  columns?: 1 | 2;
  className?: string;
  maxHeight?: string;
}
