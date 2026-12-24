import type { LoopNodeData } from "@/types/workflows/workflow";

/** Props for {@link LoopConfig}. */
export interface LoopConfigProps {
  data: LoopNodeData;
  onChange: (updates: Partial<LoopNodeData>) => void;
}
