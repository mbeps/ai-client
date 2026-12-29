import { notFound, redirect } from "next/navigation";
import { getChat } from "@/actions/chats/get-chat";
import { ChatPageClient } from "@/components/chat/chat-page-client";
import { ROUTES } from "@/config/routes";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Chat detail page within a project context — server component with validation.
 * Route parameters: `[id]` — project ID, `[chatId]` — chat ID to load.
 * Verifies chat belongs to project; redirects to standalone chat if unlinked/mismatched, returns 404 if chat not found.
 * Renders full chat interface with message tree, streaming, artifacts, and MCP tools.
 *
 * @author Maruf Bepary
 * @see ProjectPage for parent project view
 * @see AssistantChatPage for equivalent assistant-scoped chat page
 */
export default async function ProjectChatPage({
  params,
}: {
  params: Promise<{ id: string; chatId: string }>;
}) {
  const { id, chatId } = await params;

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

  if (chat.projectId !== id) {
    redirect(ROUTES.CHATS.detail(chatId));
  }

  return <ChatPageClient initialChat={chat} />;
}
