import { loadChatContext } from "@/lib/chat/load-chat-context";
import { loadThreadFromDb } from "@/lib/chat/load-thread-from-db";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";
import type { ChatExecutionResourcesParams } from "@/types/inngest/chat-execution-resources-params";

/**
 * Resolves model provider for main chat generation.
 *
 * @param userId - User identifier
 * @param model - Target model
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveChatProvider(userId: string, model?: string) {
  return model
    ? resolveProvider(userId, model)
    : resolveDefaultChatProvider(userId);
}

/**
 * Resolves model provider for subagent workers if configured.
 *
 * @param userId - User identifier
 * @param subagentModelId - Target subagent model id
 * @returns The resolved result
 * @author Maruf Bepary
 */
function resolveWorkerChatProvider(userId: string, subagentModelId?: string) {
  if (!subagentModelId) {
    return Promise.resolve(null);
  }
  return resolveProvider(userId, subagentModelId).catch(() => null);
}

/**
 * Concurrently loads user settings, model providers, chat context, and thread history.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function loadChatExecutionResources(
  params: ChatExecutionResourcesParams,
) {
  const userSettingsPromise = getUserSettingsByUserId(params.userId);
  const memoryEnabledPromise = userSettingsPromise
    .then((settings) => settings?.memoryEnabled !== false)
    .catch(() => false);

  const [userSettings, resolved, workerResolved, ctx, thread] =
    await Promise.all([
      userSettingsPromise,
      resolveChatProvider(params.userId, params.model),
      resolveWorkerChatProvider(params.userId, params.subagentModelId),
      loadChatContext(
        params.chatId,
        params.userId,
        params.selectedServerIds,
        params.selectedKbIds,
        params.selectedAgentId,
        params.selectedSkillIds,
        params.selectedSubagentIds,
        memoryEnabledPromise,
        params.chatOwnerId,
      ),
      loadThreadFromDb(params.chatId, params.userMessageId, params.userId),
    ]);

  return { userSettings, resolved, workerResolved, ctx, thread };
}
