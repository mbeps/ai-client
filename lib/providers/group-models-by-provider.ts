/**
 * Group of models belonging to a single provider.
 *
 * @author Maruf Bepary
 */
export interface ModelGroup<T extends { providerName: string }> {
  provider: string;
  items: T[];
}

/**
 * Groups model options by `providerName`, preserving insertion order of both
 * providers and their models.
 *
 * @param models - Flat list of model options with `providerName`
 * @returns Array of provider groups
 * @author Maruf Bepary
 */
export function groupModelsByProvider<T extends { providerName: string }>(
  models: readonly T[],
): ModelGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const model of models) {
    const existing = groups.get(model.providerName);
    if (existing) {
      existing.push(model);
    } else {
      groups.set(model.providerName, [model]);
    }
  }
  return Array.from(groups, ([provider, items]) => ({ provider, items }));
}
