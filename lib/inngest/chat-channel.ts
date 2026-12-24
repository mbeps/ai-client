import { channel, staticSchema } from "inngest/realtime";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";

/**
 * Realtime channel for streaming chat tokens, reasoning, and tool calls.
 * Parametrised by chatId to scope events per conversation session.
 */
export const chatChannel = channel({
  name: ({ chatId }: { chatId: string }) => `chat:${chatId}`,
  topics: {
    stream: { schema: staticSchema<ChatStreamEvent>() },
  },
});
