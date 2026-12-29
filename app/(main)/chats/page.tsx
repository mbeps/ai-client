import { redirect } from "next/navigation";
import { listChats } from "@/actions/chats/list-chats";
import { listSharedChats } from "@/actions/chats/list-shared-chats";
import { ChatsClient } from "@/app/(main)/chats/_components/chats-client";
import { ROUTES } from "@/config/routes";
import { ERROR_CODE } from "@/lib/error/error-code";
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
 * Preserves available chats when the other source cannot load.
 *
 * @see ChatsClient for client-side rendering and interactions
 */
export default async function ChatsPage() {
  const [ownRes, sharedRes] = await Promise.all([
    listChats({ includeWorkflowChats: true }),
    listSharedChats(),
  ]);
  const unavailableSources: string[] = [];
  for (const [label, result] of [
    ["your chats", ownRes],
    ["shared chats", sharedRes],
  ] as const) {
    if (result.ok) continue;
    if (result.error.code === ERROR_CODE.UNAUTHORIZED)
      redirect(ROUTES.AUTH.LOGIN.path);
    unavailableSources.push(label);
  }
  const chats = (ownRes.ok ? ownRes.value : []).map(mapChatRow);
  const sharedChats = (sharedRes.ok ? sharedRes.value : []).map(mapChatRow);
  return (
    <ChatsClient
      initialChats={chats}
      initialSharedChats={sharedChats}
      unavailableSources={unavailableSources}
    />
  );
}
