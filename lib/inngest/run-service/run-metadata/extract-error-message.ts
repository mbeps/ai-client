import type { JobStatus } from "@/types/jobs";

/**
 * Parses object error.
 *
 * @param obj - Target obj
 * @returns The resolved result
 * @author Maruf Bepary
 */
function parseObjectError(obj: Record<string, unknown>): string | undefined {
  if (obj.error) {
    if (typeof obj.error === "string") return obj.error;
    return (
      (obj.error as { message?: string }).message || JSON.stringify(obj.error)
    );
  }
  if (obj.message) {
    return String(obj.message);
  }
  return undefined;
}

/**
 * Extracts error message.
 *
 * @param status - Current status value
 * @param output - Target output
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function extractErrorMessage(
  status: JobStatus,
  output: unknown,
): string | undefined {
  if (status !== "FAILED") return undefined;
  if (!output) return "Job execution failed";
  if (typeof output === "string") return output;
  if (typeof output === "object") {
    const parsed = parseObjectError(output as Record<string, unknown>);
    if (parsed) return parsed;
  }
  return "Job execution failed";
}
