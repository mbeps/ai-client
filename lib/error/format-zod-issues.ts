import type { ZodError } from "zod";

/**
 * Formats Zod validation issues into human-readable `"path: message"` strings.
 *
 * @param error - Zod validation error instance
 * @returns Array of formatted issue strings
 * @author Maruf Bepary
 */
export function formatZodErrorIssues(error: ZodError): string[] {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `${issue.path.join(".")}: ${issue.message}`
      : issue.message,
  );
}
