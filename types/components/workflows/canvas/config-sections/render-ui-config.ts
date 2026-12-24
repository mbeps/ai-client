import type { RenderUiNodeData } from "@/types/workflows/workflow";

/** Props for {@link RenderUiConfig}. */
export interface RenderUiConfigProps {
  data: RenderUiNodeData;
  onChange: (updates: Partial<RenderUiNodeData>) => void;
}
