"use client";

import { MessageSquare, Plus } from "lucide-react";
import Link from "next/link";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ChatCard } from "@/components/chat/chat-card";
import { ChatForksDialog } from "@/components/chat/chat-forks-dialog";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROUTES } from "@/config/routes";
import { useAppStore } from "@/lib/store/use-app-store";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Represents chats client props.
 *
 * @author Maruf Bepary
 */
interface ChatsClientProps {
  initialChats: Chat[];
}

const CHAT_FILTERS = ["all", "project", "agent", "workflow", "none"] as const;

/**
 * Client-side component for the chat list page.
 * Manages search, filtering, and optimistic updates via the Zustand store.
 * Uses the shared ResourceListPage for a consistent layout.
 *
 * @param props.initialChats - The list of chats from the server.
 */
export function ChatsClient({ initialChats }: ChatsClientProps) {
  const { chats: storeChats, upsertChats } = useAppStore(
    useShallow((s) => ({ chats: s.chats, upsertChats: s.upsertChats })),
  );
  const [filter, setFilter] = useQueryState(
    "filter",
    parseAsStringLiteral(CHAT_FILTERS).withDefault("all").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [hasHydrated, setHasHydrated] = useState(false);
  const [forksChat, setForksChat] = useState<Chat | null>(null);

  // Sync initial server data into the store on mount
  useEffect(() => {
    upsertChats(initialChats);
    setHasHydrated(true);
  }, [initialChats, upsertChats]);

  const storeChatValues = Object.values(storeChats);
  const allChats =
    hasHydrated || storeChatValues.length > 0 ? storeChatValues : initialChats;

  const customFilterFn = (chat: Chat) => {
    const resolvedAgentId = chat.agentId;
    if (filter === "project" && !chat.projectId) return false;
    if (filter === "agent" && !resolvedAgentId) return false;
    if (filter === "workflow" && !chat.workflowId) return false;
    if (
      filter === "none" &&
      (chat.projectId || resolvedAgentId || chat.workflowId)
    ) {
      return false;
    }
    return true;
  };

  return (
    <>
      <ResourceListPage
        icon={<MessageSquare className="text-primary h-8 w-8" />}
        title="Chats"
        description="Your conversation history."
        items={allChats}
        renderCard={(chat) => (
          <ChatCard
            chat={chat}
            onViewForks={chat.workflowId ? undefined : () => setForksChat(chat)}
          />
        )}
        emptyStateMessage="No chats yet. Start a new conversation from the home page."
        searchPlaceholder="Search chats..."
        action={
          <Button asChild className="w-full md:w-auto">
            <Link
              href={ROUTES.HOME.path}
              onClick={() => useChatToolsStore.getState().resetDraftChat()}
            >
              <Plus className="mr-2 h-4 w-4" />
              New Chat
            </Link>
          </Button>
        }
        filterFn={(chat, query) =>
          chat.title.toLowerCase().includes(query.toLowerCase())
        }
        customFilterFn={customFilterFn}
        extraFilters={
          <Select
            value={filter}
            onValueChange={(value) => {
              if (
                CHAT_FILTERS.includes(value as (typeof CHAT_FILTERS)[number])
              ) {
                setFilter(value as (typeof CHAT_FILTERS)[number]);
              }
            }}
          >
            <SelectTrigger className="w-full md:w-[180px]">
              <SelectValue placeholder="Filter" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Chats</SelectItem>
              <SelectItem value="project">In Projects</SelectItem>
              <SelectItem value="agent">With Agents</SelectItem>
              <SelectItem value="workflow">In Workflows</SelectItem>
              <SelectItem value="none">Standalone</SelectItem>
            </SelectContent>
          </Select>
        }
      />
      {forksChat && (
        <ChatForksDialog chat={forksChat} onClose={() => setForksChat(null)} />
      )}
    </>
  );
}
