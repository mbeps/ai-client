import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { fetchProviderWithModel } from "@/lib/chat/fetch-provider-with-model";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { getLogger } from "@/lib/logger";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";

const log = getLogger(["app", "chat", "provider"]);

/**
 * Configuration for resolving a default chat or embedding provider.
 */
export interface ResolveDefaultProviderConfig {
  settingsKey: "defaultChatModelId" | "defaultEmbeddingModelId";
  modelTypes: readonly ("chat" | "embedding" | "both")[];
  kindLabel: "chat" | "embedding";
  fallbackFilters?: SQL[];
}

/**
 * Resolves the user's configured default provider/model, falling back to the
 * first available enabled model of the requested type.
 *
 * @param userId - Authenticated user ID
 * @param config - Settings key, allowed model types, and fallback filters
 * @param reasoningEffort - Optional reasoning effort override
 * @returns Resolved provider and model
 * @throws {ProviderNotConfiguredError} When no matching model is configured or enabled
 */
export async function resolveDefaultProvider(
  userId: string,
  config: ResolveDefaultProviderConfig,
  reasoningEffort?: ReasoningEffort,
): Promise<ResolvedProvider> {
  const [settings] = await db
    .select(
      (config.settingsKey === "defaultChatModelId"
        ? { defaultChatModelId: userSettings.defaultChatModelId }
        : {
            defaultEmbeddingModelId: userSettings.defaultEmbeddingModelId,
          }) as Record<
        string,
        | typeof userSettings.defaultChatModelId
        | typeof userSettings.defaultEmbeddingModelId
      >,
    )
    .from(userSettings)
    .where(eq(userSettings.userId, userId));

  const configuredModelId = settings?.[config.settingsKey] as
    | string
    | null
    | undefined;
  if (configuredModelId) {
    try {
      const filters = [inArray(aiModel.modelType, [...config.modelTypes])];
      return await (reasoningEffort
        ? fetchProviderWithModel(
            userId,
            { recordId: configuredModelId },
            filters,
            reasoningEffort,
          )
        : fetchProviderWithModel(
            userId,
            { recordId: configuredModelId },
            filters,
          ));
    } catch (err) {
      log.warn(
        `Failed to resolve default ${config.kindLabel} model, falling back: {error}`,
        {
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }
  }

  const fallbackRows = await db
    .select({ id: aiModel.id })
    .from(aiModel)
    .innerJoin(aiProvider, eq(aiModel.providerId, aiProvider.id))
    .where(
      and(
        eq(aiModel.userId, userId),
        eq(aiModel.isEnabled, true),
        eq(aiProvider.isEnabled, true),
        inArray(aiModel.modelType, [...config.modelTypes]),
      ),
    )
    .orderBy(asc(aiProvider.name), asc(aiModel.label))
    .limit(1);

  const fallback = fallbackRows[0];
  if (!fallback) {
    const article = config.kindLabel === "embedding" ? "an" : "a";
    throw new ProviderNotConfiguredError(
      `No ${config.kindLabel} model configured. Add and enable ${article} ${config.kindLabel} model in Settings → Providers.`,
    );
  }

  log.warn(`Falling back to first available ${config.kindLabel} model`);

  if (reasoningEffort) {
    return fetchProviderWithModel(
      userId,
      { recordId: fallback.id },
      config.fallbackFilters ?? [],
      reasoningEffort,
    );
  }

  if (config.fallbackFilters) {
    return fetchProviderWithModel(
      userId,
      { recordId: fallback.id },
      config.fallbackFilters,
    );
  }

  return fetchProviderWithModel(userId, { recordId: fallback.id });
}
