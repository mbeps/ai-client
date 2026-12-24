"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getChatForks } from "@/actions/chats/get-chat-forks";
import { countForksByMessageId } from "@/lib/chat/build-fork-tree";
import type { ChatForkNode } from "@/types/chat/chat-fork";

/**
 * Fetches and exposes the fork lineage family for the active chat.
 * Kept ephemeral outside Zustand to avoid cross-slice invalidation drift.
 */
export function useChatForks(
  chatId: string,
  forkedFromChatId: string | null | undefined,
  isWorkflowChat: boolean,
) {
  const [forks, setForks] = useState<ChatForkNode[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const refreshForks = useCallback(() => {
    setRefreshToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    void refreshToken;
    if (!chatId || isWorkflowChat) {
      setForks([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    void getChatForks(chatId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setForks(res.value);
        } else {
          setError(res.error.message || "Failed to load forks");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Failed to load forks");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [chatId, isWorkflowChat, refreshToken]);

  const forkCountByMessageId = useMemo(
    () => (chatId ? countForksByMessageId(forks, chatId) : new Map()),
    [forks, chatId],
  );

  const parentFork = useMemo(() => {
    if (!forkedFromChatId) return null;
    return forks.find((f) => f.id === forkedFromChatId) ?? null;
  }, [forks, forkedFromChatId]);

  return {
    forks,
    isLoading,
    error,
    refreshForks,
    forkCountByMessageId,
    parentFork,
  };
}
