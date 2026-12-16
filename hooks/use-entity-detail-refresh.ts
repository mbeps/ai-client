"use client";

import { useEffect, useRef, useState } from "react";
import type { HydratableResource } from "@/hooks/use-resource-hydration";
import { inFlightHydrations } from "@/lib/store/hydrated-resources";

export type UseEntityDetailRefreshOptions = {
  id: string;
  hasEntity: boolean;
  isHydrating: boolean;
  refresh: () => Promise<unknown>;
  resourceKey?: HydratableResource;
};

/**
 * Triggers at most one store/cache refresh per unseen entity ID after initial hydration settles.
 * Returns `true` while waiting for that refresh to settle so detail pages can show a skeleton
 * instead of prematurely calling `notFound()` or spinning indefinitely on empty stores.
 *
 * @param options - Entity presence, hydration status, and refresh callback.
 * @returns Whether the page is still waiting for the ID-keyed refresh to settle.
 * @author Maruf Bepary
 */
export function useEntityDetailRefresh({
  id,
  hasEntity,
  isHydrating,
  refresh,
  resourceKey,
}: UseEntityDetailRefreshOptions): boolean {
  const mountedRef = useRef(true);
  const refreshedForIdRef = useRef<string | null>(null);
  const [settledId, setSettledId] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (hasEntity || isHydrating || refreshedForIdRef.current === id) {
      return;
    }

    refreshedForIdRef.current = id;
    const pendingHydration = resourceKey
      ? inFlightHydrations.get(resourceKey)
      : undefined;

    Promise.resolve(pendingHydration ?? refresh())
      .catch(() => undefined)
      .finally(() => {
        if (mountedRef.current && refreshedForIdRef.current === id) {
          setSettledId(id);
        }
      });
  }, [hasEntity, id, isHydrating, refresh, resourceKey]);

  return !hasEntity && settledId !== id;
}
