import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Params for {@link useWorkflowRunArtifacts}. */
export interface UseWorkflowRunArtifactsParams {
  selectedNodeId: string | null;
  nodeStates: Record<string, WorkflowNodeRunState>;
  nodes?: WorkflowNode[];
  inputAttachmentIds?: string[];
  sharedCanvas?: boolean;
}
