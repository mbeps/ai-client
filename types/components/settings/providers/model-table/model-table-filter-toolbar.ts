import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Represents model table filter toolbar props.
 *
 * @author Maruf Bepary
 */
export type ModelTableFilterToolbarProps = {
  search: string;
  onSearchChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  providerFilter: string;
  onProviderFilterChange: (val: string) => void;
  typeFilter: "all" | "chat" | "embedding" | "both";
  onTypeFilterChange: (val: "all" | "chat" | "embedding" | "both") => void;
  providers: AiProviderRow[];
};
