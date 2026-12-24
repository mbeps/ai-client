import type { INTERNAL_TOOL_CATALOGUE } from "@/config/tools";
import type { InternalToolCategory } from "@/types/config/tools";

/**
 * Props for {@link InternalToolsGrid}.
 */
export interface InternalToolsGridProps {
  groups: [InternalToolCategory, CatalogueEntry[]][];
}

export type CatalogueEntry = (typeof INTERNAL_TOOL_CATALOGUE)[number];
