/**
 * Extracts the first truthy value among candidate items.
 *
 * @param candidates - Target candidates
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function firstNonEmpty<T>(
  ...candidates: (T | undefined | null)[]
): T | undefined {
  for (const candidate of candidates) {
    if (candidate) return candidate;
  }
  return undefined;
}
