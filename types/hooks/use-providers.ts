import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Return shape of the useProviders hook including provider list and cache refresh operations.
 *
 * @author Maruf Bepary
 */
export type UseProvidersResult = {
  providers: AiProviderRow[];
  isLoading: boolean;
  error: string | null;
  isStale: boolean;
  refresh: () => Promise<void>;
  invalidate: () => void;
};
