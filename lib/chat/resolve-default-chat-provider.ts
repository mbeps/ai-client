import { resolveDefaultProvider } from "@/lib/providers/resolve-default-provider";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";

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
  return resolveDefaultProvider(
    userId,
    {
      settingsKey: "defaultChatModelId",
      modelTypes: ["chat", "both"],
      kindLabel: "chat",
    },
    reasoningEffort,
  );
}
