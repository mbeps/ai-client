import type { Agent } from "@/types/agent/agent";

/**
 * Props for the SubagentsConfigTab component.
 */
export interface SubagentsConfigTabProps {
  title?: string;
  description?: string;
  agentId?: string;
  agents: Agent[];
  selectedSubagentIds: string[];
  onToggleSubagent: (subagentId: string) => void;
  usedByCount?: number;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  disabled?: boolean;
}
