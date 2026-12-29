import { notFound, redirect } from "next/navigation";
import { getChat } from "@/actions/chats/get-chat";
import { ChatPageClient } from "@/components/chat/chat-page-client";
import { ROUTES } from "@/config/routes";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Chat detail page within an agent context (/agents/[id]/[chatId]).
 */
export default async function AgentChatPage({
  params,
}: {
  params: Promise<{ id: string; chatId: string }>;
}) {
  const { id: rawId, chatId } = await params;
  let id: string;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    notFound();
  }

  const res = await getChat(chatId);
  if (!res.ok) {
    switch (res.error.code) {
      case ERROR_CODE.NOT_FOUND:
      case ERROR_CODE.FORBIDDEN:
        return notFound();
      case ERROR_CODE.UNAUTHORIZED:
        return redirect(ROUTES.AUTH.LOGIN.path);
      case ERROR_CODE.STORAGE_LIMIT_EXCEEDED:
        return redirect(ROUTES.SETTINGS.STORAGE.path);
      default:
        throw new Error(res.error.message);
    }
  }

  const chat = buildChatFromRows(res.value);
  const chatAgentId = chat.agentId;

  if (chatAgentId !== id) {
    redirect(ROUTES.CHATS.detail(chatId));
  }

  return <ChatPageClient initialChat={chat} />;
}
