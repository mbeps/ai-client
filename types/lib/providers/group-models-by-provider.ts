/**
 * Group of models belonging to a single provider.
 *
 * @author Maruf Bepary
 */
export interface ModelGroup<T extends { providerName: string }> {
  provider: string;
  items: T[];
}
