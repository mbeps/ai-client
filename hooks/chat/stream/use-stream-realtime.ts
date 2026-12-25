import { useCallback } from "react";
import { getChatRealtimeToken } from "@/actions/chats/chat-realtime-token";
import { isAccessOrNotFoundError } from "@/hooks/chat/stream/use-stream-db-sync";
import { useInngestRealtimeMessages } from "@/hooks/use-inngest-realtime-messages";
import { chatChannel } from "@/lib/inngest/chat-channel";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";

const STREAM_TOPICS = ["stream"] as const;

/**
 * Sets up Inngest Realtime channel subscription with token fetching and error handling.
 *
 * @param chatId - Active chat ID
 * @param chatNotFound - Flag indicating if chat is not found
 * @param setChatNotFound - Setter to mark chat as missing
 * @param resetStreamingState - Callback to reset active streaming state
 * @param handleStreamEvent - Stream event callback
 * @returns Realtime connection status and error
 * @author Maruf Bepary
 */
export function useStreamRealtimeChannel(
  chatId: string,
  chatNotFound: boolean,
  setChatNotFound: (notFound: boolean) => void,
  resetStreamingState: () => void,
  handleStreamEvent: (event: ChatStreamEvent) => void,
) {
  const handleAccessDenied = useCallback(() => {
    setChatNotFound(true);
    resetStreamingState();
  }, [resetStreamingState, setChatNotFound]);

  const fetchChatToken = useCallback(async () => {
    if (!chatId) throw new Error("No chatId");
    const res = await getChatRealtimeToken(chatId);
    if (!res.ok) {
      if (isAccessOrNotFoundError(res.error)) {
        handleAccessDenied();
      }
      throw new Error(res.error.message);
    }
    return res.value;
  }, [chatId, handleAccessDenied]);

  return useInngestRealtimeMessages<
    ChatStreamEvent,
    ReturnType<typeof chatChannel>,
    typeof STREAM_TOPICS
  >({
    channelKey: chatId,
    channel: chatId ? chatChannel({ chatId }) : undefined,
    topics: STREAM_TOPICS,
    token: fetchChatToken,
    enabled: Boolean(chatId) && !chatNotFound,
    onEvent: handleStreamEvent,
    onAccessDenied: handleAccessDenied,
  });
}
