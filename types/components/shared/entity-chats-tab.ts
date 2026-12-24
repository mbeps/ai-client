import type { Chat } from "@/types/chat/chat";

/**
 * Props for the EntityChatsTab component.
 */
export interface EntityChatsTabProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  filteredChats: Chat[];
  emptyMessage: string;
}
