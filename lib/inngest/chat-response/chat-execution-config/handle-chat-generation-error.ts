import { ChatNotFoundError } from "@/lib/chat/load-chat-context";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { isAbortError } from "@/lib/inngest/chat-response/chat-execution-config/is-abort-error";
import { getLogger } from "@/lib/logger";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";

const log = getLogger(["app", "inngest", "chat", "response"]);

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
