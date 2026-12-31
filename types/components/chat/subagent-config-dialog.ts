import type { Agent } from "@/types/agent/agent";

/**
 * Represents subagent config dialog props.
 *
 * @author Maruf Bepary
 */
export interface SubagentConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  subagentsEnabled: boolean;
  onToggleSubagents: (enabled: boolean) => void;
  subagentModelId?: string;
  onSubagentModelChange: (modelId: string | undefined) => void;
  agents?: Agent[];
  selectedSubagentIds?: string[];
  onToggleSubagentId?: (agentId: string) => void;
  onSelectSubagentIds?: (agentIds: string[]) => void;
  excludeAgentId?: string;
}
