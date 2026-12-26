"use client";

import { useEffect, useMemo, useRef } from "react";
import { listChats } from "@/actions/chats/list-chats";
import { sortByUpdatedAt } from "@/lib/sort-by-updated-at";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Hydrates chats once when the store is empty (guarded by unmount cancellation
 * and hydration epoch) and returns the entity's filtered chats sorted newest first.
 *
 * @param match - Predicate selecting chats belonging to the current entity.
 * @param searchQuery - Case-insensitive title search query.
 * @returns Filtered and sorted chat list.
 */
export function useEntityChats(
  match: (chat: Chat) => boolean,
  searchQuery: string,
): Chat[] {
  const chats = useAppStore((state) => state.chats);
  const loadChats = useAppStore((state) => state.loadChats);
  const hasFetchedRef = useRef(false);

  useEffect(() => {
    if (
      hasFetchedRef.current ||
      Object.keys(useAppStore.getState().chats).length > 0
    ) {
      return;
    }
    hasFetchedRef.current = true;
    const epoch = getHydrationEpoch();
    let cancelled = false;

    listChats()
      .then((res) => {
        if (cancelled || epoch !== getHydrationEpoch()) return;
        if (res.ok) loadChats(res.value, []);
      })
      .catch(() => {
        // Leave store untouched on transient list failure
      });

    return () => {
      cancelled = true;
    };
  }, [loadChats]);

  return useMemo(() => {
    const q = searchQuery.toLowerCase();
    return sortByUpdatedAt(
      Object.values(chats).filter(
        (c) => match(c) && c.title.toLowerCase().includes(q),
      ),
    );
  }, [chats, match, searchQuery]);
}
