"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { ROUTES } from "@/config/routes";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";

const log = getLogger(["app", "chat"]);

/**
 * Creates new chat sessions and navigates to chat detail page.
 * Integrates with Zustand store createChatDb action to persist chat to database.
 * Routes dynamically based on context: project chat, assistant chat, or standalone chat.
 * Deduplicates concurrent calls via an in-flight promise ref.
 *
 * @returns Stable async function accepting optional title, projectId, agentId; returns created chat ID.
 * @throws Errors from database creation are logged and rethrown for caller feedback.
 * @see useEntityOptions for managing created chat state mutations (rename, delete).
 * @see ROUTES for route constants.
 * @author Maruf Bepary
 */
export function useCreateChat() {
  const router = useRouter();
  const createChatDb = useAppStore((state) => state.createChatDb);
  const inFlightRef = useRef<ReturnType<typeof createChatDb> | null>(null);

  const createNewChat = useCallback(
    (title: string = "New Chat", projectId?: string, agentId?: string) => {
      if (inFlightRef.current) return inFlightRef.current;

      const promise = (async () => {
        try {
          const result = await createChatDb(title, projectId, agentId);
          if (!result.ok) {
            toast.error(result.error.message);
            return result;
          }
          const id = result.value;
          router.push(
            projectId
              ? ROUTES.PROJECTS.chat(projectId, id)
              : agentId
                ? ROUTES.AGENTS.chat(agentId, id)
                : ROUTES.CHATS.detail(id),
          );
          return result;
        } catch (error) {
          log.error("Failed to create new chat", { error });
          throw error;
        } finally {
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = promise;
      return promise;
    },
    [createChatDb, router],
  );

  return createNewChat;
}
