import { executionAbortRegistry } from "@/lib/inngest/execution-abort-registry";

const toChatKey = (chatId: string) => `chat:${chatId}`;

/**
 * Thin `chat:`-prefixed facade over `executionAbortRegistry` so existing Chat
 * callers remain insulated from key-prefix drift.
 */
export const chatAbortRegistry = {
  register: (chatId: string, initiatorUserId?: string) =>
    executionAbortRegistry.register(toChatKey(chatId), initiatorUserId),
  getInitiatorUserId: (chatId: string) =>
    executionAbortRegistry.getInitiatorUserId(toChatKey(chatId)),
  abort: (chatId: string) => executionAbortRegistry.abort(toChatKey(chatId)),
  has: (chatId: string) => executionAbortRegistry.has(toChatKey(chatId)),
  delete: (chatId: string) => executionAbortRegistry.delete(toChatKey(chatId)),
};
