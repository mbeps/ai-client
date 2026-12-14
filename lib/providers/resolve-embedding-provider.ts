import { inArray } from "drizzle-orm";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { resolveDefaultProvider } from "@/lib/providers/resolve-default-provider";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";

/**
 * Resolves the default embedding model configured in user settings.
 * Falls back to the first available enabled embedding model if default is not found or fails.
 * Logs resolution and fallback events for debugging.
 *
 * @param userId - Authenticated user ID
 * @returns Resolved default embedding provider or first available fallback
 * @throws {ProviderNotConfiguredError} When no embedding model is configured or enabled
 * @throws {ProviderKeyCorruptedError} When credential decryption fails
 * @see resolveDefaultChatProvider for chat model resolution
 * @author Maruf Bepary
 */
export async function resolveEmbeddingProvider(
  userId: string,
): Promise<ResolvedProvider> {
  return resolveDefaultProvider(userId, {
    settingsKey: "defaultEmbeddingModelId",
    modelTypes: ["embedding", "both"],
    kindLabel: "embedding",
    fallbackFilters: [inArray(aiModel.modelType, ["embedding", "both"])],
  });
}
