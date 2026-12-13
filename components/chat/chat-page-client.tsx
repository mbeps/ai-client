"use client";

import { useEffect, useState } from "react";
import { ChatUI } from "@/components/chat/chat-ui";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Props for the ChatPageClient component.
 * Bridges server-rendered chat data with client-side Zustand store hydration.
 */
interface ChatPageClientProps {
  /** Pre-fetched chat data from server with full message tree. */
  initialChat: Chat;
}

/**
 * Client-side hydration wrapper for chat pages.
 * Persists the server-provided chat to Zustand store and renders ChatUI,
 * enabling reactive updates and SSR-compatible initialization.
 * Use this as the root of any chat page server component to bridge
 * server data with client-side state management.
 *
 * @param props - Server-rendered chat data.
 * @returns ChatUI wrapped with store hydration tracking.
 * @see ChatUI for the main chat interface.
 */
export function ChatPageClient({ initialChat }: ChatPageClientProps) {
  const upsertChat = useAppStore((state) => state.upsertChat);
  const [hydratedChatId, setHydratedChatId] = useState<string | null>(null);

  useEffect(() => {
    upsertChat(initialChat);
    setHydratedChatId(initialChat.id);
  }, [initialChat, upsertChat]);

  return (
    <ChatUI
      chatId={initialChat.id}
      initialChat={initialChat}
      hasHydrated={hydratedChatId === initialChat.id}
    />
  );
}
