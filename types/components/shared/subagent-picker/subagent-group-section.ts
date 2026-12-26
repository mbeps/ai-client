import type { Agent } from "@/types/agent/agent";

/** Group of built-in or custom agents displayed in the subagent picker. */
export interface SubagentGroup {
  id: "builtin" | "custom";
  name: string;
  isBuiltIn: boolean;
  items: Agent[];
}

/** Props for a collapsible section of subagents in the picker. */
export interface SubagentGroupSectionProps {
  group: SubagentGroup;
  isExpanded: boolean;
  selectedSet: Set<string>;
  disabled: boolean;
  columns?: 1 | 2;
  onToggleExpand: (groupId: string) => void;
  onToggleAgent: (agentId: string) => void;
  onBulkSelect: (targetIds: string[], select: boolean) => void;
}
