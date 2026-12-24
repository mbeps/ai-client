"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listKnowledgebases } from "@/actions/knowledgebases/list-knowledgebases";
import { getLogger } from "@/lib/logger";
import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";

const log = getLogger(["app", "knowledgebases"]);

let inFlightKnowledgebases: Promise<KnowledgebaseWithCount[] | null> | null =
  null;

function fetchKnowledgebasesDeduped(): Promise<
  KnowledgebaseWithCount[] | null
> {
  if (inFlightKnowledgebases) {
    return inFlightKnowledgebases;
  }
  inFlightKnowledgebases = listKnowledgebases()
    .then((res) => {
      if (res.ok) {
        return res.value;
      }
      log.error("[useKnowledgebases] Failed to load knowledgebases", {
        error: res.error,
      });
      return null;
    })
    .catch((error) => {
      log.error("[useKnowledgebases] Failed to load knowledgebases", { error });
      return null;
    })
    .finally(() => {
      inFlightKnowledgebases = null;
    });
  return inFlightKnowledgebases;
}

/**
 * Fetches and manages knowledge base list with normalization and refresh control.
 * Replaces the removed knowledgebases store slice. Automatically loads on mount.
 * Provides both raw (with metadata counts) and normalized representations.
 *
 * Side effects: Fetches knowledge bases on mount, logs errors to application logger.
 * Use case: KnowledgeBase selection components, KB availability detection.
 * Constraint: Normalized form applies undefined to missing descriptions.
 *
 * @returns Object with knowledgebases (raw), normalizedKnowledgebases, isLoading state, refresh callback.
 * @throws No exceptions thrown; errors logged and swallowed.
 * @see listKnowledgebases server action for API contract.
 * @author Maruf Bepary
 */
export function useKnowledgebases(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const [knowledgebases, setKnowledgebases] = useState<
    KnowledgebaseWithCount[]
  >([]);
  const [isLoading, setIsLoading] = useState(enabled);
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const normalizedKnowledgebases = useMemo<Knowledgebase[]>(() => {
    return knowledgebases.map((kb) => ({
      ...kb,
      description: kb.description ?? undefined,
    }));
  }, [knowledgebases]);

  const refresh = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }
    try {
      const value = await fetchKnowledgebasesDeduped();
      if (!mountedRef.current) return;
      hasLoadedRef.current = true;
      if (value) {
        setKnowledgebases(value);
      }
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    refresh();
  }, [enabled, refresh]);

  return {
    knowledgebases,
    normalizedKnowledgebases,
    isLoading,
    refresh,
  };
}
