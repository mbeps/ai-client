import { env } from "@/config/env";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "abort-registry"]);

/**
 * Represents registered chat abort handle.
 *
 * @author Maruf Bepary
 */
interface RegisteredChatAbortHandle {
  controller: AbortController;
  release: () => void;
}

/**
 * Global in-memory registry of AbortControllers for active chat streams.
 * Allows /api/chat/stop to immediately abort the underlying HTTP connection
 * to the AI provider (OpenRouter, etc.) and terminate the Inngest stream loop.
 */
class ChatAbortRegistry {
  private controllers = new Map<
    string,
    { controller: AbortController; initiatorUserId?: string }
  >();

  /**
   * Registers a new AbortController for a chat.
   * If an active controller already exists for this chat, aborts it first.
   * Returns the controller and a conditional release handle that only removes
   * the registry entry if this specific controller is still the active one.
   */
  register(
    chatId: string,
    initiatorUserId?: string,
  ): RegisteredChatAbortHandle {
    const existing = this.controllers.get(chatId);
    if (existing) {
      log.debug("Aborting previous stream for chat (chatId: {chatId})", {
        chatId,
      });
      existing.controller.abort();
    }
    const controller = new AbortController();
    this.controllers.set(chatId, { controller, initiatorUserId });
    return {
      controller,
      release: () => {
        if (this.controllers.get(chatId)?.controller === controller) {
          this.controllers.delete(chatId);
          log.debug("Released active controller for chat (chatId: {chatId})", {
            chatId,
          });
        }
      },
    };
  }

  /**
   * Returns the user ID that initiated the active stream for `chatId`, if known.
   */
  getInitiatorUserId(chatId: string): string | undefined {
    return this.controllers.get(chatId)?.initiatorUserId;
  }

  /**
   * Aborts and removes the controller for a chat.
   * Returns true if a controller was found and aborted.
   */
  abort(chatId: string): boolean {
    const entry = this.controllers.get(chatId);
    if (entry) {
      entry.controller.abort();
      this.controllers.delete(chatId);
      log.info("Aborted active stream (chatId: {chatId})", { chatId });
      return true;
    }
    return false;
  }

  /**
   * Checks whether an active controller exists for a chat.
   */
  has(chatId: string): boolean {
    return this.controllers.has(chatId);
  }

  /**
   * Removes the controller for a chat upon normal completion.
   */
  delete(chatId: string): void {
    this.controllers.delete(chatId);
  }
}

const CHAT_ABORT_REGISTRY_KEY = Symbol.for("ai-client.chatAbortRegistry");

function getChatAbortRegistry(): ChatAbortRegistry {
  if (env.NODE_ENV !== "test" && !env.VITEST) {
    const g = globalThis as Record<symbol, ChatAbortRegistry | undefined>;
    if (!g[CHAT_ABORT_REGISTRY_KEY]) {
      g[CHAT_ABORT_REGISTRY_KEY] = new ChatAbortRegistry();
    }
    return g[CHAT_ABORT_REGISTRY_KEY];
  }
  return new ChatAbortRegistry();
}

/**
 * Singleton chat abort registry (persisted on `globalThis` outside tests).
 *
 * @author Maruf Bepary
 */
export const chatAbortRegistry = getChatAbortRegistry();
