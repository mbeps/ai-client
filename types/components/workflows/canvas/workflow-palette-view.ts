import type { Agent } from "@/types/agent/agent";
import type { WorkflowNodeType } from "@/types/workflows/workflow";

/** Props for {@link WorkflowPaletteView}. */
export interface WorkflowPaletteViewProps {
  agents?: Agent[];
  onAddNode: (type: WorkflowNodeType) => void;
  onAddAgentNode: (agent: Agent) => void;
}
