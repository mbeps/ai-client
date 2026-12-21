/**
 * Performs compute duration ms.
 *
 * @param startedAt - Target started at
 * @param endedAt - Target ended at
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function computeDurationMs(
  startedAt?: string | null,
  endedAt?: string | null,
): number | undefined {
  if (!startedAt) return undefined;
  const start = new Date(startedAt).getTime();
  if (endedAt) {
    const end = new Date(endedAt).getTime();
    return Math.max(0, end - start);
  }
  return Math.max(0, Date.now() - start);
}
