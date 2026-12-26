"use client";

import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { ROUTES } from "@/config/routes";
import {
  NEW_CHAT_TOOLS_KEY,
  useChatToolsStore,
} from "@/lib/store/use-chat-tools-store";

/**
 * Options for the {@link useLazyChatCreation} hook.
 */
interface UseLazyChatCreationOptions {
  activeChatId: string | null;
  createChatDb: (title: string) => Promise<string>;
  setKnowledgebaseDb: (chatId: string, kbId: string | null) => Promise<unknown>;
  onChatCreated: (newChatId: string) => void;
}

/**
 * Lazily creates a persisted chat session on first send from `/` and deduplicates
 * concurrent invocations.
 */
export function useLazyChatCreation({
  activeChatId,
  createChatDb,
  setKnowledgebaseDb,
  onChatCreated,
}: UseLazyChatCreationOptions) {
  const creatingChatPromiseRef = useRef<Promise<string | null> | null>(null);

  return useCallback(
    async (
      content: string,
      selectedKbIds: string[],
      selectedPromptId?: string | string[],
      hasAttachments = false,
    ): Promise<string | null> => {
      if (activeChatId) return activeChatId;
      if (creatingChatPromiseRef.current) {
        return creatingChatPromiseRef.current;
      }
      const hasPrompt = Array.isArray(selectedPromptId)
        ? selectedPromptId.length > 0
        : Boolean(selectedPromptId);
      if (!content.trim() && !hasPrompt && !hasAttachments) {
        toast.error("Please enter a message before sending.");
        return null;
      }
      const createPromise = (async () => {
        try {
          const title = content.trim().slice(0, 60) || "New Chat";
          const newChatId = await createChatDb(title);
          if (selectedKbIds.length > 0) {
            await setKnowledgebaseDb(newChatId, selectedKbIds[0]);
          }
          useChatToolsStore
            .getState()
            .transferChatTools(NEW_CHAT_TOOLS_KEY, newChatId);
          onChatCreated(newChatId);
          if (typeof window !== "undefined") {
            window.history.pushState(null, "", ROUTES.CHATS.detail(newChatId));
          }
          return newChatId;
        } catch (error) {
          toast.error(
            error instanceof Error ? error.message : "Failed to start chat",
          );
          return null;
        } finally {
          creatingChatPromiseRef.current = null;
        }
      })();
      creatingChatPromiseRef.current = createPromise;
      return createPromise;
    },
    [activeChatId, createChatDb, setKnowledgebaseDb, onChatCreated],
  );
}
