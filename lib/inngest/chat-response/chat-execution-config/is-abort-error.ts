/**
 * Determines if error represents an abort condition.
 *
 * @param error - Target error
 * @param abortSignal - Target abort signal
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function isAbortError(
  error: unknown,
  abortSignal: AbortSignal,
): boolean {
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "ResponseAborted")
  ) {
    return false;
  }
  return (
    abortSignal.aborted ||
    (error instanceof Error && error.name === "AbortError")
  );
}
