import type { ScheduleTriggerNodeData } from "@/types/workflows/workflow";

/** Props for {@link ScheduleTriggerConfig}. */
export interface ScheduleTriggerConfigProps {
  data: ScheduleTriggerNodeData;
  onChange: (updates: Partial<ScheduleTriggerNodeData>) => void;
}
