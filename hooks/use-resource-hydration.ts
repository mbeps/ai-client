"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLogger } from "@/lib/logger";
import {
  getHydrationEpoch,
  hydratedResources,
  inFlightHydrations,
} from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";

const log = getLogger(["app", "hydration"]);

/**
 * Resource names eligible for lazy hydration into the central Zustand store.
 *
 * @author Maruf Bepary
 */
export type HydratableResource =
  | "projects"
  | "agents"
  | "prompts"
  | "skills"
  | "mcpServers"
  | "publicMcpServers"
  | "workflows"
  | "mcpPrompts"
  | "userSettings"
  | "memories";

/**
 * Orchestrates hydration of multiple resources into Zustand store during layout/page mounts.
 * Triggers loaders only for empty resources, preventing duplicate fetches in React.StrictMode.
 * Maps resource names to store loader functions (e.g. 'projects' -> loadProjects).
 * Supports ephemeral resources like mcpPrompts (discovery-based, not persistent).
 *
 * Side effects: Calls store loader functions, updates store state, logs errors to application logger.
 * Use case: Layout pages initialising multiple stores, detail pages hydrating related resources.
 * Constraint: Loaders are called unconditionally if resource empty; no selective refresh. Uses ref to prevent re-runs in StrictMode.
 *
 * @param resources - Array of resource keys to hydrate (e.g. ['projects', 'assistants', 'userSettings']).
 * @returns Object with isLoading (true if any resource loading) and loadingResources array for tracking.
 * @throws No exceptions thrown; loader errors logged and swallowed to prevent blocking other hydrations.
 * @see useAppStore for store structure and loader function signatures.
 * @author Maruf Bepary
 */
export function useResourceHydration(resources: HydratableResource[]) {
  const [loadingResources, setLoadingResources] = useState<Set<string>>(
    new Set(),
  );
  const hydrationAttempted = useRef<Set<string>>(new Set());

  const resourcesKey = resources.join(",");
  const stableResources = useMemo(
    () => (resourcesKey ? resourcesKey.split(",") : []) as HydratableResource[],
    [resourcesKey],
  );

  const hydrate = useCallback(async (): Promise<boolean> => {
    const toLoad = stableResources.filter((res) => {
      const isPending =
        hydrationAttempted.current.has(res) || hydratedResources.has(res);
      return !isPending;
    });

    if (toLoad.length === 0) return true;

    // Mark as attempted to prevent duplicate calls in StrictMode
    toLoad.forEach((res) => {
      hydrationAttempted.current.add(res);
    });

    setLoadingResources((prev) => {
      const next = new Set(prev);
      toLoad.forEach((r) => {
        next.add(r);
      });
      return next;
    });

    const storeState = useAppStore.getState();
    let allSucceeded = true;

    const loaders = toLoad.map(async (res) => {
      // Special case for ephemeral discovery methods
      const loaderName =
        res === "mcpPrompts"
          ? "loadMcpPrompts"
          : (`load${res.charAt(0).toUpperCase()}${res.slice(1)}` as keyof typeof storeState);

      const loader = storeState[loaderName];

      if (typeof loader !== "function") {
        setLoadingResources((prev) => {
          const next = new Set(prev);
          next.delete(res);
          return next;
        });
        return;
      }

      const epoch = getHydrationEpoch();

      try {
        let inFlight = inFlightHydrations.get(res);
        if (!inFlight) {
          const requestPromise = (async () => {
            const loaderResult = await (
              loader as () => Promise<boolean | undefined>
            )();
            if (epoch !== getHydrationEpoch()) return false;
            if (loaderResult === false) return false;
            if (loaderResult === true) return true;
            const loadErr = useAppStore.getState().loadError;
            return (
              loadErr?.toLowerCase() !== `failed to load ${res.toLowerCase()}`
            );
          })().finally(() => {
            if (inFlightHydrations.get(res) === requestPromise) {
              inFlightHydrations.delete(res);
            }
          });
          inFlight = requestPromise;
          inFlightHydrations.set(res, inFlight);
        }

        const succeeded = await inFlight;
        if (succeeded && epoch === getHydrationEpoch()) {
          hydratedResources.add(res);
        } else {
          allSucceeded = false;
          hydrationAttempted.current.delete(res);
        }
      } catch (error) {
        allSucceeded = false;
        hydrationAttempted.current.delete(res);
        log.error(`[Hydration] Failed to load ${res}`, { error });
      } finally {
        setLoadingResources((prev) => {
          const next = new Set(prev);
          next.delete(res);
          return next;
        });
      }
    });

    await Promise.all(loaders);
    return allSucceeded;
  }, [stableResources]);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return {
    isLoading: loadingResources.size > 0,
    loadingResources: Array.from(loadingResources),
  };
}
