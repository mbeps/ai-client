"use client";

import { listProviders } from "@/actions/providers/list-providers";
import { useProviderRegistryResource } from "@/hooks/use-provider-registry-resource";
import { invalidateProviderCache } from "@/lib/providers/invalidate-provider-cache";
import type { UseProvidersResult } from "@/types/hooks/use-providers";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Loads the current user's AI providers via the `listProviders` server action.
 */
async function fetchProviders(): Promise<AiProviderRow[]> {
  const res = await listProviders();
  if (!res.ok) throw new Error(res.error.message);
  return res.value;
}

/**
 * Fetches and caches AI provider list with stale detection and selective refresh.
 * Uses provider-registry-cache for 30-minute stale window with 2-hour garbage collection.
 * Subscribes to cache updates, automatically triggers load on missing/stale data.
 * Retries once on transient failures; reports persistent errors in return object.
 *
 * @returns Object with providers array, loading/error states, staleness flag, refresh and invalidate methods.
 * @see useProviderRegistryResource for shared caching and retry engine.
 * @see useUserModels for model list hook with same caching pattern.
 * @author Maruf Bepary
 */
export function useProviders(): UseProvidersResult {
  const { data, isLoading, error, isStale, refresh } =
    useProviderRegistryResource(
      "providers",
      fetchProviders,
      "Failed to load providers",
    );

  return {
    providers: data,
    isLoading,
    error,
    isStale,
    refresh,
    invalidate: invalidateProviderCache,
  };
}
