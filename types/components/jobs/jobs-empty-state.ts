import type { JobFilterTab } from "@/types/jobs";

/**
 * Represents jobs empty state props.
 *
 * @author Maruf Bepary
 */
export interface JobsEmptyStateProps {
  activeTab: JobFilterTab;
  searchQuery: string;
}
