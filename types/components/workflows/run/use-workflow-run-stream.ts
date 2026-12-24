import type {
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowWithGraph,
} from "@/types/workflows/workflow";

/** Params for {@link useWorkflowRunStream}. */
export interface UseWorkflowRunStreamParams {
  runId: string;
  run: WorkflowRunItem | null;
  workflow: WorkflowWithGraph | null;
  setRun: React.Dispatch<React.SetStateAction<WorkflowRunItem | null>>;
  setNodeStates: React.Dispatch<
    React.SetStateAction<Record<string, WorkflowNodeRunState>>
  >;
  setSelectedNodeId: (nodeId: string | null) => void;
  setIsArtifactOpen?: (open: boolean) => void;
  loadAttachmentUrls: (ids: string[]) => Promise<void>;
}
