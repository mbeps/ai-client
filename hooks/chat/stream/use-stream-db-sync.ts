import { clearInflightState } from "@/hooks/chat/stream/use-stream-inflight-state";
import { buildChatFromRows } from "@/lib/chat/message-tree-utils";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { isAccessOrNotFoundError } from "@/lib/error/is-access-or-not-found-error";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";
import type { ToolResult } from "@/types/chat/tool-result";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "stream"]);

/**
 * Finds assistant message in fetched history matching assistant ID or target parent ID.
 *
 * @param messages - Array of message rows from database
 * @param assistantId - Specific assistant message ID to find, if known
 * @param targetParentId - Fallback user turn parent message ID to match against
 * @returns Matched message row or undefined
 * @author Maruf Bepary
 */
export function findMatchingAssistantMessage<
  T extends {
    id: string;
    role: string;
    parentId?: string | null;
    content: string;
  },
>(
  messages: T[],
  assistantId: string | null,
  targetParentId?: string | null,
): T | undefined {
  return messages.find((m) => {
    if (m.role !== "assistant") return false;
    if (assistantId) return m.id === assistantId;
    if (targetParentId) return m.parentId === targetParentId;
    return true;
  });
}

/**
 * Verifies if the chat exists in local store.
 *
 * @param chatId - Chat identifier to check
 * @returns True if chat is present in Zustand store
 * @author Maruf Bepary
 */
export function isChatInStore(chatId: string): boolean {
  if (!chatId) return false;
  const chats = useAppStore.getState().chats;
  return Boolean(chats?.[chatId]);
}

/**
 * Ensures there is an assistant ID or parent ID to match against in DB sync.
 *
 * @param assistantId - Candidate assistant message ID
 * @param targetParentId - Candidate parent message ID
 * @returns True if at least one matching key exists
 * @author Maruf Bepary
 */
export function hasValidSyncTarget(
  assistantId: string | null,
  targetParentId?: string,
): boolean {
  if (assistantId) return true;
  return Boolean(targetParentId);
}

/**
 * Handles database sync errors, cleanly setting not-found state if chat was deleted.
 *
 * @param err - Sync error thrown
 * @param setChatNotFound - Setter to mark chat as deleted/not found
 * @param resetStreamingState - Callback to reset active streaming state
 * @author Maruf Bepary
 */
export function handleSyncError(
  err: unknown,
  setChatNotFound: (notFound: boolean) => void,
  resetStreamingState: () => void,
) {
  if (isAccessOrNotFoundError(err)) {
    setChatNotFound(true);
    resetStreamingState();
    return;
  }
  log.error("Failed to sync chat from DB", { error: err });
}

/**
 * Applies full chat from DB rows and notifies completion callback.
 *
 * @param chatId - ID of chat being updated
 * @param data - Database rows containing chat and message models
 * @param assistantMsg - Resolved assistant message object with text content
 * @param upsertChat - Store action to update or insert chat
 * @param onDone - Optional completion callback invoked with response content
 * @author Maruf Bepary
 */
export function applySyncedAssistantMessage(
  chatId: string,
  data: Parameters<typeof buildChatFromRows>[0],
  assistantMsg: { content: string; metadata?: string | null },
  upsertChat: (chat: Chat) => void,
  onDone?: (
    content: string,
    toolResults?: readonly (ToolCallState | ToolResult)[],
  ) => void,
) {
  clearInflightState(chatId);
  const fullChat = buildChatFromRows(data);
  upsertChat(fullChat);
  if (onDone) {
    const syncedMeta = parseMessageMetadata(assistantMsg.metadata ?? null);
    onDone(assistantMsg.content, syncedMeta.toolData?.toolResults);
  }
}

/**
 * Resolves the parent message ID to associate with the synced assistant message.
 *
 * @param userMsgId - Message ID of user turn
 * @param activeLeaf - Current active leaf node in thread
 * @returns Resolved parent message ID
 * @author Maruf Bepary
 */
export function resolveSyncTargetParentId(
  userMsgId: string | null,
  activeLeaf?: { id: string },
): string | undefined {
  if (userMsgId) return userMsgId;
  return activeLeaf ? activeLeaf.id : undefined;
}
