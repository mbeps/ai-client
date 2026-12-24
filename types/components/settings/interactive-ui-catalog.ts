import type {
  InteractiveUICategory,
  InteractiveUiActionInfo,
  InteractiveUiComponentInfo,
} from "@/types/config/interactive-ui-catalog-meta";

export interface InteractiveUiCatalogProps {
  groups: [InteractiveUICategory, InteractiveUiComponentInfo[]][];
  actions: InteractiveUiActionInfo[];
}
