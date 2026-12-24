import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunTimeline}. */
export interface WorkflowRunTimelineProps {
  nodes: WorkflowNode[];
  nodeStates: Record<string, WorkflowNodeRunState>;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}
