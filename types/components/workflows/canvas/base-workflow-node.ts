import type { ReactNode } from "react";
import type { WorkflowVisualNodeStatus } from "@/types/components/workflows/canvas/node-status-indicator";
import type { WorkflowNodeData } from "@/types/workflows/workflow";

export interface WorkflowCanvasNodeData {
  label: string;
  nodeData: WorkflowNodeData;
  status?: WorkflowVisualNodeStatus;
  requiresFileUpload?: boolean;
  linkedAgent?: { id: string; name: string } | null;
  missingAgent?: boolean;
  onConfigure?: (nodeId: string) => void;
  onDelete?: (nodeId: string) => void;
  readOnly?: boolean;
  [key: string]: unknown;
}

export interface BaseWorkflowNodeProps {
  id: string;
  selected?: boolean;
  data: WorkflowCanvasNodeData;
  icon: ReactNode;
  accentClassName?: string;
  hasTargetHandle?: boolean;
  hasSourceHandle?: boolean;
  customSourceHandles?: ReactNode;
  children?: ReactNode;
}
