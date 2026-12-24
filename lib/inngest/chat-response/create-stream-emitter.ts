import type { chatChannel } from "@/lib/inngest/chat-channel";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";

const log = getLogger(["app", "inngest", "chat", "response"]);

/**
 * Binds an Inngest stream to a publisher that ignores events after cancellation.
 * @param abortSignal - Signal that prevents publishing after the chat stops.
 * @param stream - Realtime stream associated with the chat response.
 */
export function createStreamEmitter(
  abortSignal: AbortSignal,
  stream: ReturnType<typeof chatChannel>["stream"],
) {
  return async (data: ChatStreamEvent) => {
    if (abortSignal.aborted) return;
    try {
      await inngest.realtime.publish(stream, data);
    } catch (err) {
      log.warn("Failed to publish chat stream event to Inngest Realtime", {
        error: err instanceof Error ? err.message : String(err),
        type: data.type,
      });
    }
  };
}
