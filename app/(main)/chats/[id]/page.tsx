import { notFound } from "next/navigation";
import { getChat } from "@/actions/chats/get-chat";
import { ChatPageClient } from "@/components/chat/chat-page-client";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Chat detail page with streaming message view and AI interaction.
 * Route: /chats/[id]. Server-renders chat history and client hydrates with real-time streaming.
 * URL parameter [id]: chat UUID.
 * Protected route — requires ownership of the chat; returns 404 if not found.
 *
 * @author Maruf Bepary
 * @param params - Promise resolving to {id: chatId}
 * @see ChatPageClient for streaming and branching UI.
 */
export default async function ChatPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: chatId } = await params;

  const res = await getChat(chatId);
  if (!res.ok) {
    if (
      res.error.code === ERROR_CODE.NOT_FOUND ||
      res.error.code === ERROR_CODE.INVALID_INPUT
    ) {
      notFound();
    }
    throw new Error(res.error.message || "Failed to load chat");
  }

  const chat = buildChatFromRows(res.value);

  return <ChatPageClient initialChat={chat} />;
}
