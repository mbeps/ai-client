import type { JobFilterTab } from "@/types/jobs";

/**
 * Represents jobs stat counts.
 *
 * @author Maruf Bepary
 */
export interface JobsStatCounts {
  running: number;
  queued: number;
  completed: number;
  failed: number;
  all?: number;
}

/**
 * Represents jobs stat cards props.
 *
 * @author Maruf Bepary
 */
export interface JobsStatCardsProps {
  counts: JobsStatCounts;
  activeTab: JobFilterTab;
  onTabChange: (tab: JobFilterTab) => void;
  awaitingApprovalCount?: number;
}
