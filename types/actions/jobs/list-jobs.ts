import type { JobStatus } from "@/types/jobs";

/**
 * Filter and pagination options for querying running Inngest jobs.
 */
export interface ListJobsOptions {
  /** Optional status filters to restrict retrieved runs. */
  status?: JobStatus[];
  /** Maximum number of job runs to return. */
  limit?: number;
}
