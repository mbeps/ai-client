// Module-level: tracks resources that have been successfully hydrated this session,
// active in-flight hydration promises, and a monotonic epoch incremented on sign-out.
// Exported for test teardown and hydration coordination — do not mutate arbitrarily.

/**
 * Resources that have been successfully hydrated in the current session epoch.
 *
 * @author Maruf Bepary
 */
export const hydratedResources = new Set<string>();

/**
 * In-flight hydration promises keyed by resource name to deduplicate concurrent mounts.
 *
 * @author Maruf Bepary
 */
export const inFlightHydrations = new Map<string, Promise<boolean>>();

let hydrationEpoch = 0;

/**
 * Returns the current monotonic hydration epoch.
 * Loaders capture this before awaiting and discard results if the epoch changes mid-flight.
 *
 * @returns Current hydration epoch counter.
 * @author Maruf Bepary
 */
export function getHydrationEpoch(): number {
  return hydrationEpoch;
}

/**
 * Clears all hydration tracking state and advances the epoch so any in-flight
 * loaders from a prior session cannot write into the new session's store.
 *
 * @author Maruf Bepary
 */
export function clearHydrationState(): void {
  hydratedResources.clear();
  inFlightHydrations.clear();
  hydrationEpoch += 1;
}
