"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ROUTES } from "@/config/routes";
import { fetchProviderRegistryWithCache } from "@/lib/providers/fetch-provider-registry-with-cache";
import { getProviderRegistryCachedData } from "@/lib/providers/get-provider-registry-cached-data";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import { isProviderRegistryCacheFresh } from "@/lib/providers/is-provider-registry-cache-fresh";
import { providerRegistryCacheStore } from "@/lib/providers/registry-cache-store";
import { subscribeProviderRegistryCache } from "@/lib/providers/subscribe-provider-registry-cache";
import type {
  ProviderModelType,
  ReasoningEffortFormat,
} from "@/schemas/providers/provider-registry";
import type { AiModelWithProvider } from "@/types/provider/ai-model-with-provider";

const RETRY_COUNT = 1;

/**
 * Normalized model option formatted for selection menus and forms.
 *
 * @author Maruf Bepary
 */
export type UserModelOption = {
  id: string;
  modelId: string;
  label: string;
  providerName: string;
  providerId: string;
  modelType: "chat" | "embedding" | "both";
  contextWindow: number;
  embeddingDimensions: number | null;
  capTools: boolean;
  capVision: boolean;
  capReasoning: boolean;
  capStructuredOutput: boolean;
  reasoningEffortFormat: ReasoningEffortFormat;
  modelOptions?: string | null;
  isEnabled: boolean;
  providerIsEnabled: boolean;
};

/**
 * Return shape of the useUserModels hook containing filtered options and raw models.
 *
 * @author Maruf Bepary
 */
export type UseUserModelsResult = {
  models: UserModelOption[];
  rawModels: AiModelWithProvider[];
  isLoading: boolean;
  error: string | null;
  isStale: boolean;
  refresh: () => Promise<void>;
  invalidate: () => void;
};

/**
 * Filters and normalizes raw provider models by enabled state and requested model type.
 *
 * @param rawModels - Raw model rows with provider metadata.
 * @param type - Model type filter ('chat', 'embedding', or 'both').
 * @returns Sorted normalized UserModelOption array.
 * @author Maruf Bepary
 */
export function filterUserModelOptions(
  rawModels: AiModelWithProvider[],
  type: ProviderModelType,
): UserModelOption[] {
  const typeSet =
    type === "chat"
      ? new Set(["chat", "both"])
      : type === "embedding"
        ? new Set(["embedding", "both"])
        : new Set(["both"]);

  return rawModels
    .filter(
      (model) => model.isEnabled === true && model.providerIsEnabled === true,
    )
    .filter((model) => typeSet.has(model.modelType))
    .map((model) => ({
      id: model.id,
      modelId: model.modelId,
      label: model.label,
      providerId: model.providerId,
      providerName: model.providerName,
      modelType: model.modelType as ProviderModelType,
      contextWindow: model.contextWindow,
      embeddingDimensions: model.embeddingDimensions,
      capTools: model.capTools,
      capVision: model.capVision,
      capReasoning: model.capReasoning,
      capStructuredOutput: model.capStructuredOutput,
      reasoningEffortFormat:
        (model.reasoningEffortFormat as ReasoningEffortFormat) || "none",
      modelOptions: model.modelOptions,
      isEnabled: model.isEnabled,
      providerIsEnabled: model.providerIsEnabled,
    }))
    .sort((a, b) => {
      if (a.providerName !== b.providerName) {
        return a.providerName.localeCompare(b.providerName);
      }

      return a.label.localeCompare(b.label);
    });
}

/**
 * Fetches, filters, and normalises user-accessible AI models with type filtering.
 * Uses provider-registry-cache with 30-minute stale window.
 * Returns both raw (unfiltered with provider metadata) and processed models (filtered by type, sorted).
 * Filters by model type (chat, embedding, both) and enabled status (model + provider).
 * Automatically loads on mount if cache empty or stale; retries once on failure.
 *
 * Side effects: Fetches from cache or listModels() server action, subscribes to cache updates.
 * Use case: Model selector dropdowns, capability checking (tools, vision, reasoning), embedding model selection.
 * Constraint: Cache is global; invalidate() affects all component instances. Type filter only applies to returned models.
 *
 * @param type - Model type filter: 'chat' (default), 'embedding', or 'both'. Only affects models array, not rawModels.
 * @returns Object with models (filtered, sorted), rawModels (raw), loading/error states, staleness, refresh and invalidate methods.
 * @throws No exceptions thrown; errors returned in error field.
 * @see fetchProviderRegistryWithCache for cache implementation.
 * @see useProviders for provider list hook with same caching pattern.
 * @author Maruf Bepary
 */
export function useUserModels(
  type: ProviderModelType = "chat",
): UseUserModelsResult {
  const [initialCached] = useState(() =>
    getProviderRegistryCachedData<AiModelWithProvider[]>("models", {
      silent: true,
    }),
  );
  const [rawModels, setRawModels] = useState<AiModelWithProvider[]>(
    () => initialCached ?? [],
  );
  const [isLoading, setIsLoading] = useState(() => initialCached == null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadModels = useCallback(async (force?: boolean) => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setError(null);

    let attempts = 0;

    while (true) {
      let expectedGen = providerRegistryCacheStore.cache.models.generation;
      try {
        const fetchPromise = fetchProviderRegistryWithCache(
          "models",
          async () => {
            const response = await fetch(ROUTES.API.MODELS.path, {
              method: "GET",
              cache: "no-store",
            });
            if (!response.ok) {
              const body = (await response.json().catch(() => null)) as {
                error?: string;
              } | null;
              throw new Error(body?.error || "Failed to load models");
            }
            const rows = (await response.json()) as AiModelWithProvider[];
            // Revive JSON ISO strings back to Date to preserve AiModelWithProvider contract.
            return rows.map((row) => ({
              ...row,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            }));
          },
          {
            force: force ?? false,
          },
        );
        expectedGen = providerRegistryCacheStore.cache.models.generation;
        const models = await fetchPromise;

        if (
          !mountedRef.current ||
          requestId !== requestIdRef.current ||
          providerRegistryCacheStore.cache.models.generation !== expectedGen
        ) {
          return;
        }
        setRawModels(models);
        setIsLoading(false);
        return;
      } catch (err) {
        if (
          !mountedRef.current ||
          requestId !== requestIdRef.current ||
          providerRegistryCacheStore.cache.models.generation !== expectedGen
        ) {
          return;
        }
        if (attempts >= RETRY_COUNT) {
          setError(
            err instanceof Error ? err.message : "Failed to load models",
          );
          setIsLoading(false);
          return;
        }
        attempts += 1;
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribeModels = subscribeProviderRegistryCache("models", () => {
      const cached = getProviderRegistryCachedData<AiModelWithProvider[]>(
        "models",
        { silent: true },
      );
      if (cached === null) {
        void loadModels(false);
      } else {
        setRawModels(cached);
      }
    });

    return () => {
      unsubscribeModels();
    };
  }, [loadModels]);

  useEffect(() => {
    const hasCached =
      getProviderRegistryCachedData<AiModelWithProvider[]>("models", {
        silent: true,
      }) != null;

    if (!hasCached || !isProviderRegistryCacheFresh("models")) {
      void Promise.resolve().then(() => loadModels());
      return;
    }

    Promise.resolve().then(() => setIsLoading(false));
  }, [loadModels]);

  const models = useMemo(
    () => filterUserModelOptions(rawModels, type),
    [rawModels, type],
  );

  const refresh = useCallback(() => loadModels(true), [loadModels]);
  const invalidate = useCallback(() => {
    invalidateProviderRegistryCache(["models"]);
  }, []);

  return {
    models,
    rawModels,
    isLoading,
    error,
    isStale: !isProviderRegistryCacheFresh("models"),
    refresh,
    invalidate,
  };
}
