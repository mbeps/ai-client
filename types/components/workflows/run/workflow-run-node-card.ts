import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowRunNodeCard}. */
export interface WorkflowRunNodeCardProps {
  node: WorkflowNode;
  state?: WorkflowNodeRunState;
  isSelected: boolean;
  onClick: () => void;
}
