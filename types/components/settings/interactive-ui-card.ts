import type { InteractiveUiComponentInfo } from "@/types/config/interactive-ui-catalog-meta";

export interface InteractiveUiCardProps {
  component: InteractiveUiComponentInfo;
  showPreview: boolean;
  onTogglePreview: () => void;
}
