/**
 * Formats milliseconds into a human-readable duration string
 * (e.g. `450ms`, `1.2s`, `1m 5.0s`).
 *
 * @param ms - Duration in milliseconds
 * @returns Formatted duration string
 * @author Maruf Bepary
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds.toFixed(1)}s`;
}
