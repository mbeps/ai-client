import type { IfConditionNodeData } from "@/types/workflows/workflow";

/** Props for {@link IfConditionConfig}. */
export interface IfConditionConfigProps {
  data: IfConditionNodeData;
  onChange: (updates: Partial<IfConditionNodeData>) => void;
}
