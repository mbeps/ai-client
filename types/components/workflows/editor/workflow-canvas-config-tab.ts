import type { WorkflowCanvasConfig } from "@/types/workflows/workflow";

/** Props for {@link WorkflowCanvasConfigTab}. */
export interface WorkflowCanvasConfigTabProps {
  canvasConfig: WorkflowCanvasConfig;
  onCanvasConfigChange: (config: WorkflowCanvasConfig) => void;
}
