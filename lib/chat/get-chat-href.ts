import { ROUTES } from "@/config/routes";

/**
 * Resolves the canonical URL for a chat based on its project or agent scope.
 *
 * @param chat - Minimal chat identifiers used for routing
 * @returns Route path string from centralised ROUTES config
 */
export function getChatHref(chat: {
  id: string;
  projectId?: string | null;
  agentId?: string | null;
}): string {
  if (chat.projectId) return ROUTES.PROJECTS.chat(chat.projectId, chat.id);
  if (chat.agentId) return ROUTES.AGENTS.chat(chat.agentId, chat.id);
  return ROUTES.CHATS.detail(chat.id);
}
