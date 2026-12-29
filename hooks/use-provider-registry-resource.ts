"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppException } from "@/lib/error/app-exception";
import { fetchProviderRegistryWithCache } from "@/lib/providers/fetch-provider-registry-with-cache";
import { getProviderRegistryCachedData } from "@/lib/providers/get-provider-registry-cached-data";
import { isProviderRegistryCacheFresh } from "@/lib/providers/is-provider-registry-cache-fresh";
import { providerRegistryCacheStore } from "@/lib/providers/registry-cache-store";
import { subscribeProviderRegistryCache } from "@/lib/providers/subscribe-provider-registry-cache";
import type { AppError } from "@/types/error/app-error";

const RETRY_COUNT = 1;

/**
 * Shared cache-backed resource loader hook for `providerRegistryCacheStore`
 * entries (`"providers"` and `"models"`). Handles initial cached hydration,
 * cache subscription, stale-on-mount reload, single transient retry, unmount
 * cancellation, request-id races, and cache generation guards.
 *
 * @param key - Cache bucket key in `providerRegistryCacheStore`.
 * @param fetcher - Async function that loads fresh data from the backend.
 * @param fallbackErrorMessage - Error message when a non-Error value is thrown.
 * @returns Cached data array, loading/error states, staleness flag, and `refresh`.
 */
export function useProviderRegistryResource<T>(
  key: "providers" | "models",
  fetcher: () => Promise<T[]>,
  fallbackErrorMessage: string,
): {
  data: T[];
  isLoading: boolean;
  error: string | null;
  errorDetails: AppError | null;
  isStale: boolean;
  refresh: () => Promise<void>;
} {
  const [initialCached] = useState(() =>
    getProviderRegistryCachedData<T[]>(key, { silent: true }),
  );
  const [data, setData] = useState<T[]>(() => initialCached ?? []);
  const [isLoading, setIsLoading] = useState(() => initialCached == null);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<AppError | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (force?: boolean) => {
      const requestId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);
      setErrorDetails(null);

      let attempts = 0;
      while (true) {
        let expectedGen = providerRegistryCacheStore.cache[key].generation;
        try {
          const fetchPromise = fetchProviderRegistryWithCache(
            key,
            () => fetcherRef.current(),
            { force: force ?? false },
          );
          expectedGen = providerRegistryCacheStore.cache[key].generation;
          const nextData = await fetchPromise;
          if (
            !mountedRef.current ||
            requestId !== requestIdRef.current ||
            providerRegistryCacheStore.cache[key].generation !== expectedGen
          ) {
            return;
          }
          setData(nextData);
          setIsLoading(false);
          return;
        } catch (err) {
          if (
            !mountedRef.current ||
            requestId !== requestIdRef.current ||
            providerRegistryCacheStore.cache[key].generation !== expectedGen
          ) {
            return;
          }
          if (attempts >= RETRY_COUNT) {
            setError(err instanceof Error ? err.message : fallbackErrorMessage);
            setErrorDetails(err instanceof AppException ? err.error : null);
            setIsLoading(false);
            return;
          }
          attempts += 1;
        }
      }
    },
    [key, fallbackErrorMessage],
  );

  useEffect(() => {
    return subscribeProviderRegistryCache(key, () => {
      const cached = getProviderRegistryCachedData<T[]>(key, { silent: true });
      if (cached === null) {
        void load(false);
      } else {
        setData(cached);
      }
    });
  }, [key, load]);

  useEffect(() => {
    const hasCached =
      getProviderRegistryCachedData<T[]>(key, { silent: true }) != null;

    if (!hasCached || !isProviderRegistryCacheFresh(key)) {
      void Promise.resolve().then(() => load());
      return;
    }

    Promise.resolve().then(() => setIsLoading(false));
  }, [key, load]);

  const refresh = useCallback(() => load(true), [load]);

  return {
    data,
    isLoading,
    error,
    errorDetails,
    isStale: !isProviderRegistryCacheFresh(key),
    refresh,
  };
}
