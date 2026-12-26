import type {
  InteractiveUICategory,
  InteractiveUiActionInfo,
  InteractiveUiComponentInfo,
} from "@/types/config/interactive-ui-catalog-meta";

/** Props for the interactive UI component and action catalog view. */
export interface InteractiveUiCatalogProps {
  groups: [InteractiveUICategory, InteractiveUiComponentInfo[]][];
  actions: InteractiveUiActionInfo[];
}
