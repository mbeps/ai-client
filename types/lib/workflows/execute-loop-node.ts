import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  WorkflowExecutionContext,
  WorkflowMutableState,
  WorkflowStepTools,
} from "@/types/lib/workflows/workflow-run-helpers";
import type {
  LoopNodeData,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Parameters for executing a `loop` flow-control node. */
export interface ExecuteLoopNodeParams
  extends Omit<WorkflowExecutionContext, "allNodes">,
    WorkflowMutableState {
  step: WorkflowStepTools;
  node: WorkflowNode & { data: LoopNodeData };
  sortedNodes: WorkflowNode[];
  edges: WorkflowEdge[];
  loopBodyMap: Map<string, Set<string>>;
  nodeStates: Record<string, WorkflowNodeRunState>;
  activeArtifact: ArtifactData | null;
}
