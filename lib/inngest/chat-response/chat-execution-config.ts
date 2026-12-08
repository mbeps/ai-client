import { isStepCount, type ModelMessage, type ToolSet } from "ai";
import { env } from "@/config/env";
import {
  ChatNotFoundError,
  loadChatContext,
} from "@/lib/chat/load-chat-context";
import { loadThreadFromDb } from "@/lib/chat/load-thread-from-db";
import { resolveDefaultChatProvider } from "@/lib/chat/resolve-default-chat-provider";
import { resolveProvider } from "@/lib/chat/resolve-provider";
import { checkVisionSupport } from "@/lib/chat/vision-guard";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { ToolsNotSupportedError } from "@/lib/error/tools-not-supported-error";
import { VisionNotSupportedError } from "@/lib/error/vision-not-supported-error";
import type { ChatStreamEvent } from "@/lib/inngest/chat-channel";
import type { ResolvedChatProvider } from "@/lib/inngest/chat-response/chat-response-types";
import { getLogger } from "@/lib/logger";
import { getUserSettingsByUserId } from "@/lib/user/get-user-settings-by-id";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { ToolApprovalMap } from "@/types/tool/approval";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Determines if error represents an abort condition.
 *
 * @param error - Target error
 * @param abortSignal - Target abort signal
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function isAbortError(
  error: unknown,
  abortSignal: AbortSignal,
): boolean {
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "ResponseAborted")
  ) {
    return false;
  }
  return (
    abortSignal.aborted ||
    (error instanceof Error && error.name === "AbortError")
  );
}

/**
 * Determines if error represents a chat not found condition.
 *
 * @param error - Target error
 * @returns The resolved result
 * @author Maruf Bepary
 */
function isChatNotFoundError(error: unknown): boolean {
  return (
    error instanceof ChatNotFoundError ||
    (error as Record<string, unknown> | null)?.code === "CHAT_NOT_FOUND" ||
    (error instanceof AppException && error.error.code === ERROR_CODE.NOT_FOUND)
  );
}

/**
 * Validates that model capabilities satisfy user and tool requirements.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function validateModelCapabilities(params: {
  isToolCallingModel: boolean;
  hasExternalMcpTools: boolean;
  selectedTools?: string[];
  thread: Parameters<typeof checkVisionSupport>[0];
  capVision?: boolean;
}): void {
  const {
    isToolCallingModel,
    hasExternalMcpTools,
    selectedTools,
    thread,
    capVision,
  } = params;

  const requestedExternalMcp =
    hasExternalMcpTools ||
    Boolean(
      selectedTools?.some(
        (id: string) =>
          !id.startsWith("internal:tool:") &&
          id !== "search_knowledge_base" &&
          id !== "get_file_url" &&
          id !== "load_skill",
      ),
    );

  if (!isToolCallingModel && requestedExternalMcp) {
    throw new ToolsNotSupportedError();
  }

  if (!checkVisionSupport(thread, Boolean(capVision))) {
    throw new VisionNotSupportedError();
  }
}

/**
 * Extracts valid file attachment metadata with storage keys from chat history.
 *
 * @param thread - Array of chat messages in the conversation
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function extractFileAttachments(
  thread: Array<{
    attachments?: Array<{ name: string; key: string; type?: string }>;
  }>,
) {
  return thread
    .flatMap((m) => m.attachments ?? [])
    .map((a) => ({ name: a.name, key: a.key, type: a.type }))
    .filter((a) => a.key);
}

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
 * Represents chat execution resources params.
 *
 * @author Maruf Bepary
 */
export interface ChatExecutionResourcesParams {
  userId: string;
  chatId: string;
  userMessageId: string;
  model?: string;
  subagentModelId?: string;
  selectedServerIds?: string[];
  selectedKbIds?: string[];
  selectedAgentId?: string;
  selectedAssistantId?: string;
  selectedSkillIds?: string[];
  selectedSubagentIds?: string[];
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
        params.selectedAgentId ?? params.selectedAssistantId,
        params.selectedSkillIds,
        params.selectedSubagentIds,
        memoryEnabledPromise,
      ),
      loadThreadFromDb(params.chatId, params.userMessageId, params.userId),
    ]);

  return { userSettings, resolved, workerResolved, ctx, thread };
}

/**
 * Computes maximum tool step allowance for orchestrator.
 *
 * @param isSubagentDelegationEnabled - Target is subagent delegation enabled
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function resolveOrchestratorMaxSteps(
  isSubagentDelegationEnabled: boolean,
): number {
  return isSubagentDelegationEnabled
    ? Math.max(env.CHAT_MAX_STEPS * 2, 20)
    : env.CHAT_MAX_STEPS;
}

/**
 * Configures parameters for primary text streaming invocation.
 *
 * @param params - Target params
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function buildStreamExecutionConfig(params: {
  resolved: ResolvedChatProvider;
  resolvedModelId: string;
  abortSignal: AbortSignal;
  systemPrompt: string;
  finalMessages: ModelMessage[];
  allTools?: ToolSet;
  hasAnyTools: boolean;
  maxSteps: number;
  reasoningEffort?: ReasoningEffort;
  toolApproval?: ToolApprovalMap;
  experimental_toolApprovalSecret?: string | Uint8Array;
}) {
  return {
    model: params.resolved.sdkProvider.chat(params.resolvedModelId),
    headers: params.reasoningEffort
      ? { "x-ai-client-reasoning-effort": params.reasoningEffort }
      : undefined,
    abortSignal: params.abortSignal,
    instructions: params.systemPrompt,
    messages: params.finalMessages,
    tools: params.allTools,
    stopWhen: params.hasAnyTools ? isStepCount(params.maxSteps) : undefined,
    ...(params.toolApproval ? { toolApproval: params.toolApproval } : {}),
    ...(params.experimental_toolApprovalSecret
      ? {
          experimental_toolApprovalSecret:
            params.experimental_toolApprovalSecret,
        }
      : {}),
  };
}

/**
 * Handles errors during generation with clean abort/cancellation checking.
 *
 * @param error - Target error
 * @param abortSignal - Target abort signal
 * @param chatId - Chat session identifier
 * @param emit - Target emit
 * @returns The resolved result
 * @author Maruf Bepary
 */
export async function handleChatGenerationError(
  error: unknown,
  abortSignal: AbortSignal,
  chatId: string,
  emit: (data: ChatStreamEvent) => Promise<void>,
): Promise<void> {
  if (isAbortError(error, abortSignal)) {
    log.info("Chat generation cleanly aborted by user (chatId: {chatId})", {
      chatId,
    });
    return;
  }
  if (isChatNotFoundError(error)) {
    log.info(
      "Chat generation cleanly aborted or chat not found (chatId: {chatId})",
      { chatId },
    );
    return;
  }
  const appErr = toAppError(error);
  const errorMsg = appErr.message;
  log.error("Chat generation failed in Inngest (chatId: {chatId}): {error}", {
    chatId,
    error: error instanceof Error ? error.message : errorMsg,
    code: appErr.code,
  });
  await emit({ type: "error", message: errorMsg, code: appErr.code });
  throw error;
}
