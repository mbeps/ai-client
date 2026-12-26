import { listChats } from "@/actions/chats/list-chats";
import { listSharedChats } from "@/actions/chats/list-shared-chats";
import { ChatsClient } from "@/app/(main)/chats/_components/chats-client";
import type { Chat } from "@/types/chat/chat";
import type { ChatRow } from "@/types/chat/chat-row";

/** Converts a database `ChatRow` into the client-side `Chat` shape. */
function mapChatRow(row: ChatRow): Chat {
  return {
    id: row.id,
    title: row.title,
    projectId: row.projectId ?? undefined,
    agentId: row.agentId ?? undefined,
    workflowId: row.workflowId ?? undefined,
    knowledgebaseId: row.knowledgebaseId ?? null,
    forkedFromChatId: row.forkedFromChatId ?? undefined,
    forkedFromMessageId: row.forkedFromMessageId ?? undefined,
    forkPointMessageId: row.forkPointMessageId ?? undefined,
    forkGroupId: row.forkGroupId ?? undefined,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    messages: {},
    currentLeafId: row.currentLeafId ?? null,
    access: row.access,
  };
}

/**
 * Chats listing page — server component fetching owned and shared user chats from database.
 * Displays searchable grid of chat cards with options to create new chats.
 * Gracefully handles fetch failures by rendering empty list.
 *
 * @see ChatsClient for client-side rendering and interactions
 */
export default async function ChatsPage() {
  const [ownRes, sharedRes] = await Promise.all([
    listChats({ includeWorkflowChats: true }),
    listSharedChats(),
  ]);
  const chats = (ownRes.ok ? ownRes.value : []).map(mapChatRow);
  const sharedChats = (sharedRes.ok ? sharedRes.value : []).map(mapChatRow);
  return <ChatsClient initialChats={chats} initialSharedChats={sharedChats} />;
}
