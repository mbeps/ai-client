import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  WorkflowExecutionContext,
  WorkflowMutableState,
  WorkflowStepTools,
} from "@/types/lib/workflows/workflow-run-helpers";
import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Parameters for executing a workflow node with human review and tool approval gates. */
export interface ExecuteNodeWithGatesParams
  extends WorkflowExecutionContext,
    WorkflowMutableState {
  step: WorkflowStepTools;
  node: WorkflowNode;
  stepIndex: number;
  nodeStates: Record<string, WorkflowNodeRunState>;
  activeArtifact: ArtifactData | null;
  stepIdPrefix?: string;
}
