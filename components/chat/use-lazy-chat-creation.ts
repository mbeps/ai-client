"use client";

import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { ROUTES } from "@/config/routes";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import {
  NEW_CHAT_TOOLS_KEY,
  useChatToolsStore,
} from "@/lib/store/use-chat-tools-store";

import type { AppState } from "@/types/app/app-state";

/**
 * Options for the {@link useLazyChatCreation} hook.
 */
interface UseLazyChatCreationOptions {
  activeChatId: string | null;
  createChatDb: AppState["createChatDb"];
  setKnowledgebaseDb: AppState["setKnowledgebaseDb"];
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
  const unboundChatRef = useRef<{ id: string; epoch: number } | null>(null);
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
      const epoch = getHydrationEpoch();
      const createPromise = (async () => {
        try {
          let newChatId =
            unboundChatRef.current?.epoch === epoch
              ? unboundChatRef.current.id
              : undefined;
          if (!newChatId) {
            const title = content.trim().slice(0, 60) || "New Chat";
            const created = await createChatDb(title);
            if (getHydrationEpoch() !== epoch) return null;
            if (!created.ok) {
              toast.error(created.error.message);
              return null;
            }
            newChatId = created.value;
            unboundChatRef.current = { id: newChatId, epoch };
          }
          if (selectedKbIds.length > 0) {
            const binding = await setKnowledgebaseDb(
              newChatId,
              selectedKbIds[0],
            );
            if (getHydrationEpoch() !== epoch) return null;
            if (!binding?.ok) {
              toast.error(
                binding?.error.message ?? "Failed to bind knowledge base",
              );
              return null;
            }
          }
          unboundChatRef.current = null;
          useChatToolsStore
            .getState()
            .transferChatTools(NEW_CHAT_TOOLS_KEY, newChatId);
          onChatCreated(newChatId);
          if (typeof window !== "undefined") {
            window.history.pushState(null, "", ROUTES.CHATS.detail(newChatId));
          }
          return newChatId;
        } catch (error) {
          if (getHydrationEpoch() === epoch) {
            toast.error(
              error instanceof Error ? error.message : "Failed to start chat",
            );
          }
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
