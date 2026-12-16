/**
 * Duck-types an error by message pattern. Providers express failures inconsistently (no shared status codes), so matching relies on well-known message fragments, matched case-insensitively.
 *
 * @param error - Target error
 * @param patterns - Target patterns
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function matchesErrorPatterns(
  error: unknown,
  patterns: string[],
): boolean {
  const err = error as { message?: unknown; responseBody?: unknown } | null;
  const message = String(err?.message ?? "").toLowerCase();
  const responseBody =
    typeof err?.responseBody === "string" ? err.responseBody.toLowerCase() : "";
  const combined = `${message}\n${responseBody}`.trim();
  if (!combined) return false;
  return patterns.some((p) => combined.includes(p));
}
