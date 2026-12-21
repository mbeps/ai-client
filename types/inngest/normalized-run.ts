import type { JobStatus } from "@/types/jobs";

/**
 * Normalized run fields across Inngest REST v2, GraphQL, and flat shapes.
 *
 * @author Maruf Bepary
 */
export interface NormalizedRun {
  payloadData?: Record<string, unknown>;
  eventName: string;
  functionName: string;
  functionId: string;
  status: JobStatus;
  queuedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  output: unknown;
}
