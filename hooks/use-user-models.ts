"use client";

import { useCallback, useMemo } from "react";
import { ROUTES } from "@/config/routes";
import { useProviderRegistryResource } from "@/hooks/use-provider-registry-resource";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type {
  UserModelOption,
  UseUserModelsResult,
} from "@/types/hooks/use-user-models";
import type { AiModelWithProvider } from "@/types/provider/ai-model-with-provider";
import type {
  ProviderModelType,
  ReasoningEffortFormat,
} from "@/types/schemas/providers/provider-registry";

/**
 * Fetches user-accessible models from the models API and revives date fields.
 */
async function fetchModels(): Promise<AiModelWithProvider[]> {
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
}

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
 *
 * @param type - Model type filter: 'chat' (default), 'embedding', or 'both'.
 * @returns Object with models (filtered, sorted), rawModels (raw), loading/error states, staleness, refresh and invalidate methods.
 * @see useProviderRegistryResource for shared caching and retry engine.
 * @see useProviders for provider list hook with same caching pattern.
 * @author Maruf Bepary
 */
export function useUserModels(
  type: ProviderModelType = "chat",
): UseUserModelsResult {
  const {
    data: rawModels,
    isLoading,
    error,
    isStale,
    refresh,
  } = useProviderRegistryResource(
    "models",
    fetchModels,
    "Failed to load models",
  );

  const models = useMemo(
    () => filterUserModelOptions(rawModels, type),
    [rawModels, type],
  );

  const invalidate = useCallback(() => {
    invalidateProviderRegistryCache(["models"]);
  }, []);

  return {
    models,
    rawModels,
    isLoading,
    error,
    isStale,
    refresh,
    invalidate,
  };
}
