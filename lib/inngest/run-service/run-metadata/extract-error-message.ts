import type { JobStatus } from "@/types/jobs";

/** Engine output may contain raw upstream diagnostics from older workers. */
export function extractErrorMessage(
  status: JobStatus,
  _output: unknown,
): string | undefined {
  if (status !== "FAILED") return undefined;
  return "Job execution failed";
}
