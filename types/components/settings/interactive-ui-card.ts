import type { InteractiveUiComponentInfo } from "@/types/config/interactive-ui-catalog-meta";

/** Props for a card displaying metadata and preview toggle for a generative UI component. */
export interface InteractiveUiCardProps {
  component: InteractiveUiComponentInfo;
  showPreview: boolean;
  onTogglePreview: () => void;
}
