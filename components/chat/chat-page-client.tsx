"use client";

import { useEffect, useState } from "react";
import { ChatUI } from "@/components/chat/chat-ui";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Module-level cache tracking chat IDs whose initial messages have been dispatched.
 * Prevents duplicate dispatch when users navigate back/forward in browser history.
 */
const handledInitialChatIds = new Set<string>();

/**
 * Clears the module-level initial chat dispatch cache (e.g. on sign-out).
 */
export function clearHandledInitialChatIds(): void {
  handledInitialChatIds.clear();
}

/**
 * Props for the ChatPageClient component.
 * Bridges server-rendered chat data with client-side Zustand store hydration.
 */
interface ChatPageClientProps {
  /** Pre-fetched chat data from server with full message tree. */
  initialChat: Chat;

  /** Optional message to send immediately after hydration. */
  initialMessage?: string;
}

/**
 * Client-side hydration wrapper for chat pages.
 * Persists the server-provided chat to Zustand store and renders ChatUI,
 * enabling reactive updates and SSR-compatible initialization.
 * Use this as the root of any chat page server component to bridge
 * server data with client-side state management.
 *
 * @param props - Server-rendered chat data and optional initial message.
 * @returns ChatUI wrapped with store hydration and initial message tracking.
 * @see ChatUI for the main chat interface.
 */
export function ChatPageClient({
  initialChat,
  initialMessage,
}: ChatPageClientProps) {
  const upsertChat = useAppStore((state) => state.upsertChat);
  const [hasSentInitial, setHasSentInitial] = useState(
    () =>
      Object.keys(initialChat.messages).length > 0 ||
      handledInitialChatIds.has(initialChat.id),
  );

  useEffect(() => {
    upsertChat(initialChat);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("msg")) {
        url.searchParams.delete("msg");
        window.history.replaceState(
          {},
          "",
          url.pathname + (url.search ? url.search : ""),
        );
      }
    }
  }, [initialChat, upsertChat]);

  return (
    <ChatUI
      chatId={initialChat.id}
      initialChat={initialChat}
      initialMessage={
        !hasSentInitial && !handledInitialChatIds.has(initialChat.id)
          ? initialMessage
          : undefined
      }
      onInitialMessageSent={() => {
        handledInitialChatIds.add(initialChat.id);
        setHasSentInitial(true);
      }}
    />
  );
}
