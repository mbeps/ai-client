import type { StateCreator } from "zustand";
import { createChat } from "@/actions/chats/create-chat";
import { deleteChat } from "@/actions/chats/delete-chat";
import { deleteChatFile as deleteChatFileAction } from "@/actions/chats/delete-chat-file";
import { deleteMessage as deleteMessageAction } from "@/actions/chats/delete-message";
import { duplicateChat as duplicateChatAction } from "@/actions/chats/duplicate-chat";
import { forkChat as forkChatAction } from "@/actions/chats/fork-chat";
import { moveChat as moveChatAction } from "@/actions/chats/move-chat";
import { renameChat as renameChatAction } from "@/actions/chats/rename-chat";
import { updateChatKnowledgebase } from "@/actions/chats/update-chat-knowledgebase";
import { updateCurrentLeaf as updateCurrentLeafAction } from "@/actions/chats/update-current-leaf";
import { updateMessageMetadata as updateMessageMetadataAction } from "@/actions/chats/update-message-metadata";
import { stripDeletedFileRefs } from "@/lib/chat/strip-deleted-file-refs";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { buildChatAfterSubtreeRemoval } from "@/lib/store/slices/chat/build-chat-after-subtree-removal";
import { buildChatWithCurrentLeaf } from "@/lib/store/slices/chat/build-chat-with-current-leaf";
import { buildChatWithInsertedMessage } from "@/lib/store/slices/chat/build-chat-with-inserted-message";
import { buildChatWithKnowledgebase } from "@/lib/store/slices/chat/build-chat-with-knowledgebase";
import { buildChatWithMessageMetadata } from "@/lib/store/slices/chat/build-chat-with-message-metadata";
import { buildChatWithMovedProject } from "@/lib/store/slices/chat/build-chat-with-moved-project";
import { buildChatWithRenamedTitle } from "@/lib/store/slices/chat/build-chat-with-renamed-title";
import { buildChatWithUpdatedAttachments } from "@/lib/store/slices/chat/build-chat-with-updated-attachments";
import { buildNewChatFromRow } from "@/lib/store/slices/chat/build-new-chat-from-row";
import { createChatRollbackState } from "@/lib/store/slices/chat/create-chat-rollback-state";
import { groupMessagesByChatId } from "@/lib/store/slices/chat/group-messages-by-chat-id";
import { initializeChatsFromRows } from "@/lib/store/slices/chat/initialize-chats-from-rows";
import { mergeUpsertedChat } from "@/lib/store/slices/chat/merge-upserted-chat";
import { populateMessagesAndTree } from "@/lib/store/slices/chat/populate-messages-and-tree";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";
import type { AppState } from "@/types/app/app-state";

/**
 * Normalizes a thrown error into a structured INTERNAL Result failure.
 */
function toInternalError(error: unknown, fallbackMessage: string) {
  return fail({
    code: ERROR_CODE.INTERNAL,
    message:
      error instanceof Error && error.message ? error.message : fallbackMessage,
    ref: crypto.randomUUID(),
  });
}

/**
 * Type representing the chat-specific slice of the global Zustand store.
 * Includes all chat management actions (create, delete, update messages, etc.)
 * and database persistence methods.
 *
 * @see createChatSlice for the implementation
 */
type ChatSlice = Pick<
  AppState,
  | "chats"
  | "addMessage"
  | "deleteMessage"
  | "deleteMessageDb"
  | "deleteChatFileDb"
  | "updateMessageAttachments"
  | "updateMessageMetadataDb"
  | "loadChats"
  | "upsertChat"
  | "upsertChats"
  | "renameChatDb"
  | "moveChatDb"
  | "createChatDb"
  | "forkChatDb"
  | "duplicateChatDb"
  | "deleteChatDb"
  | "setKnowledgebaseDb"
  | "setCurrentLeafDb"
  | "resetChatState"
>;

/**
 * Creates the chat slice of the Zustand store. Manages in-memory chat state, message trees, and branching conversations.
 * Implements optimistic UI patterns with database sync via server actions.
 *
 * Implementation details:
 * - Messages form a tree with parentId and childrenIds for branching
 * - currentLeafId tracks the active message branch for rendering
 * - Recursive deletion handles entire subtrees (message + all descendants)
 * - Pure state-transition builders are delegated to individual helpers in lib/store/slices/chat/
 *
 * @param set - Zustand set function
 * @param get - Zustand get function
 * @returns Initialized ChatSlice
 * @author Maruf Bepary
 */
export const createChatSlice: StateCreator<AppState, [], [], ChatSlice> = (
  set,
  get,
) => ({
  chats: {},

  addMessage: (chatId, params) => {
    const newMessageId = params.id ?? crypto.randomUUID();
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;

      return {
        chats: {
          ...state.chats,
          [chatId]: buildChatWithInsertedMessage(chat, params, newMessageId),
        },
      };
    });
  },

  deleteMessage: (chatId, messageId) => {
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;

      const { updatedChat } = buildChatAfterSubtreeRemoval(chat, messageId);

      return {
        chats: {
          ...state.chats,
          [chatId]: updatedChat,
        },
      };
    });
  },

  deleteMessageDb: async (chatId, messageId) => {
    const chat = get().chats[chatId];
    if (!chat) return;

    const { newLeafId } = buildChatAfterSubtreeRemoval(chat, messageId);
    const epoch = getHydrationEpoch();

    const previousChat = get().chats[chatId];
    get().deleteMessage(chatId, messageId);
    try {
      const res = await deleteMessageAction(chatId, messageId, newLeafId);
      if (getHydrationEpoch() !== epoch) return;
      if (res?.ok === false) {
        throw new Error(res.error?.message || "Failed to delete message");
      }
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      throw error;
    }
  },

  deleteChatFileDb: async (chatId, target) => {
    const previousChat = get().chats[chatId];
    const targetMsg = previousChat?.messages[target.messageId];
    if (!previousChat || !targetMsg) return undefined;

    const candidateIds = target.url
      ? Object.keys(previousChat.messages)
      : [target.messageId];
    const previousMessages: Record<string, typeof targetMsg> = {};
    const nextMessages: Record<string, typeof targetMsg> = {};

    for (const id of candidateIds) {
      const msg = previousChat.messages[id];
      const isTarget = id === target.messageId;
      const scrubbed = stripDeletedFileRefs(
        { metadata: msg.metadata ?? null, content: msg.content },
        isTarget
          ? { attachmentId: target.attachmentId, url: target.url }
          : { url: target.url },
      );
      const nextAttachments =
        isTarget && target.attachmentId
          ? (msg.attachments ?? []).filter((a) => a.id !== target.attachmentId)
          : msg.attachments;

      if (isTarget || scrubbed.metadataChanged || scrubbed.contentChanged) {
        previousMessages[id] = msg;
        nextMessages[id] = {
          ...msg,
          attachments: nextAttachments,
          metadata: scrubbed.metadata,
          content: scrubbed.content as string,
        };
      }
    }

    const rollbackMessages = () => {
      set((state) => {
        const chat = state.chats[chatId];
        if (!chat) return state;
        const restored = { ...chat.messages };
        for (const [id, prevMsg] of Object.entries(previousMessages)) {
          if (restored[id]) {
            restored[id] = prevMsg;
          }
        }
        return {
          chats: {
            ...state.chats,
            [chatId]: { ...chat, messages: restored },
          },
        };
      });
    };

    set((state) => ({
      chats: {
        ...state.chats,
        [chatId]: {
          ...state.chats[chatId],
          messages: { ...state.chats[chatId].messages, ...nextMessages },
        },
      },
    }));

    const epoch = getHydrationEpoch();
    try {
      const res = await deleteChatFileAction({
        chatId,
        messageId: target.messageId,
        attachmentId: target.attachmentId,
        url: target.url,
      });
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        rollbackMessages();
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        rollbackMessages();
      }
      return toInternalError(error, "Failed to delete file");
    }
  },

  setCurrentLeafDb: async (chatId, leafId) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[chatId];
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;
      return {
        chats: {
          ...state.chats,
          [chatId]: buildChatWithCurrentLeaf(chat, leafId),
        },
      };
    });
    try {
      const res = await updateCurrentLeafAction(chatId, leafId);
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return toInternalError(error, "Failed to switch message branch");
    }
  },

  updateMessageAttachments: (chatId, messageId, attachments) => {
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;
      const updatedChat = buildChatWithUpdatedAttachments(
        chat,
        messageId,
        attachments,
      );
      if (!updatedChat) return state;
      return {
        chats: {
          ...state.chats,
          [chatId]: updatedChat,
        },
      };
    });
  },

  updateMessageMetadataDb: async (chatId, messageId, metadata) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[chatId];
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;
      const updatedChat = buildChatWithMessageMetadata(
        chat,
        messageId,
        metadata,
      );
      if (!updatedChat) return state;
      return {
        chats: {
          ...state.chats,
          [chatId]: updatedChat,
        },
      };
    });
    try {
      const res = await updateMessageMetadataAction(messageId, metadata);
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return toInternalError(error, "Failed to update message metadata");
    }
  },

  loadChats: (rows, messageRows, attachmentRows) => {
    const existingChats = get().chats;
    const messageRowsByChatId = groupMessagesByChatId(messageRows);
    const chats = initializeChatsFromRows(
      rows,
      existingChats,
      messageRowsByChatId,
    );

    if (messageRows.length === 0) {
      set({ chats });
      return;
    }

    populateMessagesAndTree(chats, messageRows, attachmentRows);
    set({ chats });
  },

  upsertChat: (chat) => {
    set((state) => ({
      chats: {
        ...state.chats,
        [chat.id]: mergeUpsertedChat(state.chats[chat.id], chat),
      },
    }));
  },

  upsertChats: (incomingChats) => {
    if (incomingChats.length === 0) return;
    set((state) => {
      const nextChats = { ...state.chats };
      for (const chat of incomingChats) {
        nextChats[chat.id] = mergeUpsertedChat(nextChats[chat.id], chat);
      }
      return { chats: nextChats };
    });
  },

  renameChatDb: async (id, title) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[id];
    set((state) => {
      const chat = state.chats[id];
      if (!chat) return state;
      return {
        chats: {
          ...state.chats,
          [id]: buildChatWithRenamedTitle(chat, title),
        },
      };
    });
    try {
      const res = await renameChatAction(id, title);
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, id, previousChat),
        }));
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, id, previousChat),
        }));
      }
      return toInternalError(error, "Failed to rename chat");
    }
  },

  moveChatDb: async (id, projectId) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[id];
    set((state) => {
      const chat = state.chats[id];
      if (!chat) return state;
      return {
        chats: {
          ...state.chats,
          [id]: buildChatWithMovedProject(chat, projectId),
        },
      };
    });
    try {
      const res = await moveChatAction(id, projectId);
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, id, previousChat),
        }));
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, id, previousChat),
        }));
      }
      return toInternalError(error, "Failed to move chat");
    }
  },

  createChatDb: async (title, projectId, assistantId) => {
    const epoch = getHydrationEpoch();
    const res = await createChat(title, projectId, assistantId);
    const row =
      res && typeof res === "object" && "ok" in res
        ? res.ok
          ? res.value
          : null
        : (res as Awaited<ReturnType<typeof createChat>> extends {
            ok: true;
            value: infer V;
          }
            ? V
            : never);
    if (!row) {
      throw new Error(
        (res as { error?: { message?: string } } | null)?.error?.message ??
          "Failed to create chat",
      );
    }
    if (getHydrationEpoch() !== epoch) return row.id;
    const newChat = buildNewChatFromRow(row);
    set((state) => ({ chats: { ...state.chats, [row.id]: newChat } }));
    return row.id;
  },

  forkChatDb: async (chatId, messageId, title) => {
    const epoch = getHydrationEpoch();
    try {
      const res = await forkChatAction({ chatId, messageId, title });
      if (res.ok && getHydrationEpoch() === epoch) {
        const newChat = buildNewChatFromRow(res.value);
        set((state) => ({
          chats: { ...state.chats, [res.value.id]: newChat },
        }));
      }
      return res;
    } catch (error) {
      return toInternalError(error, "Failed to fork chat");
    }
  },

  duplicateChatDb: async (chatId, title) => {
    const epoch = getHydrationEpoch();
    try {
      const res = await duplicateChatAction({ chatId, title });
      if (res.ok && getHydrationEpoch() === epoch) {
        const newChat = buildNewChatFromRow(res.value);
        set((state) => ({
          chats: { ...state.chats, [res.value.id]: newChat },
        }));
      }
      return res;
    } catch (error) {
      return toInternalError(error, "Failed to duplicate chat");
    }
  },

  deleteChatDb: async (chatId) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[chatId];
    set((state) => {
      const { [chatId]: removed, ...rest } = state.chats;
      return { chats: rest };
    });
    try {
      const res = await deleteChat(chatId);
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      } else {
        useChatToolsStore.getState().clearChatTools(chatId);
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return toInternalError(error, "Failed to delete chat");
    }
  },

  setKnowledgebaseDb: async (chatId, kbId) => {
    const epoch = getHydrationEpoch();
    const previousChat = get().chats[chatId];
    set((state) => {
      const chat = state.chats[chatId];
      if (!chat) return state;
      return {
        chats: {
          ...state.chats,
          [chatId]: buildChatWithKnowledgebase(chat, kbId),
        },
      };
    });
    try {
      const res = await updateChatKnowledgebase({
        chatId,
        knowledgebaseId: kbId,
      });
      if (getHydrationEpoch() !== epoch) return res;
      if (res?.ok === false) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return res;
    } catch (error) {
      if (getHydrationEpoch() === epoch) {
        set((state) => ({
          chats: createChatRollbackState(state.chats, chatId, previousChat),
        }));
      }
      return toInternalError(error, "Failed to update knowledge base");
    }
  },

  resetChatState: () => {
    set({ chats: {} });
  },
});
