/**
 * Represents model filters.
 *
 * @author Maruf Bepary
 */
export type ModelFilters = {
  search: string;
  providerFilter: string;
  statusFilter: string;
  typeFilter: "all" | "chat" | "embedding" | "both";
};
