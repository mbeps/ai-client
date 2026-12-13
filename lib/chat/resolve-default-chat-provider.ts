import { and, asc, eq, inArray } from "drizzle-orm";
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
 * Resolves the default chat model configured in user settings.
 * Falls back to the first available enabled chat model if default is not found or fails.
 * Logs resolution and fallback events for debugging.
 *
 * @param userId - Authenticated user ID
 * @returns Resolved default chat provider or first available fallback
 * @throws {ProviderNotConfiguredError} When no chat model is configured or enabled
 * @throws {ProviderKeyCorruptedError} When credential decryption fails
 * @author Maruf Bepary
 */
export async function resolveDefaultChatProvider(
  userId: string,
  reasoningEffort?: ReasoningEffort,
): Promise<ResolvedProvider> {
  const [settings] = await db
    .select({ defaultChatModelId: userSettings.defaultChatModelId })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));

  if (settings?.defaultChatModelId) {
    try {
      return await (reasoningEffort
        ? fetchProviderWithModel(
            userId,
            { recordId: settings.defaultChatModelId },
            [inArray(aiModel.modelType, ["chat", "both"])],
            reasoningEffort,
          )
        : fetchProviderWithModel(
            userId,
            { recordId: settings.defaultChatModelId },
            [inArray(aiModel.modelType, ["chat", "both"])],
          ));
    } catch (err) {
      log.warn("Failed to resolve default chat model, falling back: {error}", {
        error: err instanceof Error ? err.message : String(err),
      });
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
        inArray(aiModel.modelType, ["chat", "both"]),
      ),
    )
    .orderBy(asc(aiProvider.name), asc(aiModel.label))
    .limit(1);

  const fallback = fallbackRows[0];
  if (!fallback) {
    throw new ProviderNotConfiguredError(
      "No chat model configured. Add and enable a chat model in Settings → Providers.",
    );
  }

  log.warn("Falling back to first available chat model");

  return reasoningEffort
    ? fetchProviderWithModel(
        userId,
        { recordId: fallback.id },
        [],
        reasoningEffort,
      )
    : fetchProviderWithModel(userId, { recordId: fallback.id });
}
