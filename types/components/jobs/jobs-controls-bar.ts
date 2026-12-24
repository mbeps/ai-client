import type { JobFilterTab } from "@/types/jobs";

/**
 * Represents jobs controls bar props.
 *
 * @author Maruf Bepary
 */
export interface JobsControlsBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeTab: JobFilterTab;
  totalJobs: number;
  onShowAll: () => void;
  autoRefresh: boolean;
  onAutoRefreshChange: (enabled: boolean) => void;
  onRefresh: () => void;
  loading: boolean;
}
