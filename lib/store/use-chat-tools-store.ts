import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Key used to store ephemeral tool selections made on the home page before a chat is created.
 */
export const NEW_CHAT_TOOLS_KEY = "__new__";
const MAX_PERSISTED_CHATS = 200;

/**
 * Caps a record to the most recently inserted `MAX_PERSISTED_CHATS` keys.
 *
 * @param record - Map-like record keyed by chat ID
 * @returns Original or trimmed record
 */
function capRecordKeys<T>(record: Record<string, T>): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length <= MAX_PERSISTED_CHATS) return record;
  const trimmed: Record<string, T> = {};
  for (const key of keys.slice(-MAX_PERSISTED_CHATS)) {
    trimmed[key] = record[key];
  }
  return trimmed;
}

/** Zustand store state and actions for per-chat tool selections and approval modes. */
interface ChatToolsState {
  toolsByChat: Record<string, string[]>;
  approvalModeByChat: Record<string, ApprovalMode>;
  draftResetNonce: number;
  setChatTools: (chatId: string, tools: string[]) => void;
  setChatApprovalMode: (chatId: string, mode: ApprovalMode) => void;
  clearChatTools: (chatId: string) => void;
  transferChatTools: (fromChatId: string, toChatId: string) => void;
  resetDraftChat: () => void;
  clearAll: () => void;
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

/**
 * Minimal Zustand store persisted to localStorage for storing per-chat tool selections.
 * Allows user-toggled tool preferences to survive page refreshes while falling back to
 * project/assistant/global defaults when uncustomized.
 *
 * @author Maruf Bepary
 */
export const useChatToolsStore = create<ChatToolsState>()(
  persist(
    (set) => ({
      toolsByChat: {},
      approvalModeByChat: {},
      draftResetNonce: 0,

      setChatTools: (chatId, tools) => {
        set((state) => ({
          toolsByChat: {
            ...state.toolsByChat,
            [chatId]: tools,
          },
        }));
      },

      setChatApprovalMode: (chatId, mode) => {
        set((state) => ({
          approvalModeByChat: {
            ...state.approvalModeByChat,
            [chatId]: mode,
          },
        }));
      },

      clearChatTools: (chatId) => {
        set((state) => {
          const hasTools = chatId in state.toolsByChat;
          const hasMode = chatId in state.approvalModeByChat;
          if (!hasTools && !hasMode) return state;
          const { [chatId]: _tools, ...restTools } = state.toolsByChat;
          const { [chatId]: _mode, ...restModes } = state.approvalModeByChat;
          return {
            toolsByChat: restTools,
            approvalModeByChat: restModes,
          };
        });
      },

      transferChatTools: (fromChatId, toChatId) => {
        set((state) => {
          const fromTools = state.toolsByChat[fromChatId];
          const fromMode = state.approvalModeByChat[fromChatId];
          if (fromTools === undefined && fromMode === undefined) return state;

          const { [fromChatId]: _tools, ...restTools } = state.toolsByChat;
          const { [fromChatId]: _mode, ...restModes } =
            state.approvalModeByChat;
          return {
            toolsByChat:
              fromTools !== undefined
                ? { ...restTools, [toChatId]: fromTools }
                : restTools,
            approvalModeByChat:
              fromMode !== undefined
                ? { ...restModes, [toChatId]: fromMode }
                : restModes,
          };
        });
      },

      resetDraftChat: () => {
        set((state) => {
          const { [NEW_CHAT_TOOLS_KEY]: _tools, ...restTools } =
            state.toolsByChat;
          const { [NEW_CHAT_TOOLS_KEY]: _mode, ...restModes } =
            state.approvalModeByChat;
          return {
            toolsByChat: restTools,
            approvalModeByChat: restModes,
            draftResetNonce: state.draftResetNonce + 1,
          };
        });
      },

      clearAll: () => {
        set({
          toolsByChat: {},
          approvalModeByChat: {},
          draftResetNonce: 0,
        });
      },
    }),
    {
      name: "chat-tool-selections",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
      partialize: (state) => {
        const { [NEW_CHAT_TOOLS_KEY]: _newTools, ...restTools } =
          state.toolsByChat;
        const { [NEW_CHAT_TOOLS_KEY]: _newMode, ...restModes } =
          state.approvalModeByChat;
        return {
          toolsByChat: capRecordKeys(restTools),
          approvalModeByChat: capRecordKeys(restModes),
        };
      },
      merge: (persistedState, currentState) => {
        if (!persistedState || typeof persistedState !== "object") {
          return currentState;
        }
        const persisted = persistedState as Partial<ChatToolsState>;
        const { [NEW_CHAT_TOOLS_KEY]: _newTools, ...restTools } =
          persisted.toolsByChat ?? currentState.toolsByChat;
        const { [NEW_CHAT_TOOLS_KEY]: _newMode, ...restModes } =
          persisted.approvalModeByChat ?? currentState.approvalModeByChat;
        return {
          ...currentState,
          toolsByChat: restTools,
          approvalModeByChat: restModes,
        };
      },
    },
  ),
);
