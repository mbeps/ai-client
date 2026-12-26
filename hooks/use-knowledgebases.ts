"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { hydratedResources } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import type { HydratableResource } from "@/types/hooks/use-resource-hydration";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

const KB_RESOURCES: HydratableResource[] = ["knowledgebases"];
const NO_RESOURCES: HydratableResource[] = [];

/**
 * Exposes workspace knowledge bases backed by the epoch-guarded Zustand entity slice.
 * Deduplicates concurrent mounts via `useResourceHydration` and supports explicit
 * `refresh()` bypassing `hydratedResources` after mutations.
 */
export function useKnowledgebases(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const { knowledgebases, loadKnowledgebases } = useAppStore(
    useShallow((state) => ({
      knowledgebases: state.knowledgebases,
      loadKnowledgebases: state.loadKnowledgebases,
    })),
  );
  const { isLoading: isHydrating } = useResourceHydration(
    enabled ? KB_RESOURCES : NO_RESOURCES,
  );

  const [hasSettled, setHasSettled] = useState(
    () => !enabled || hydratedResources.has("knowledgebases"),
  );
  const sawHydratingRef = useRef(false);
  const prevEnabledRef = useRef(enabled);

  useEffect(() => {
    if (!enabled) {
      prevEnabledRef.current = false;
      sawHydratingRef.current = false;
      setHasSettled(true);
      return;
    }
    if (!prevEnabledRef.current) {
      prevEnabledRef.current = true;
      sawHydratingRef.current = false;
      if (!hydratedResources.has("knowledgebases")) {
        setHasSettled(false);
      }
    }
    if (isHydrating) {
      sawHydratingRef.current = true;
      return;
    }
    if (sawHydratingRef.current || hydratedResources.has("knowledgebases")) {
      setHasSettled(true);
    }
  }, [enabled, isHydrating]);

  const normalizedKnowledgebases = useMemo<Knowledgebase[]>(() => {
    return knowledgebases.map((kb) => ({
      ...kb,
      description: kb.description ?? undefined,
    }));
  }, [knowledgebases]);

  const refresh = useCallback(async () => {
    const succeeded = await loadKnowledgebases();
    if (succeeded) {
      hydratedResources.add("knowledgebases");
    }
    setHasSettled(true);
  }, [loadKnowledgebases]);

  const isLoading =
    enabled &&
    !hydratedResources.has("knowledgebases") &&
    knowledgebases.length === 0 &&
    !hasSettled;

  return {
    knowledgebases,
    normalizedKnowledgebases,
    isLoading,
    refresh,
  };
}
