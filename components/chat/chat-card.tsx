"use client";

import { format } from "date-fns";
import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { ChatOptions } from "@/components/chat/chat-options";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getChatHref } from "@/lib/chat/get-chat-href";
import type { Chat } from "@/types/chat/chat";

/**
 * Props for the ChatCard component.
 *
 */
interface ChatCardProps {
  /** The chat entity to display. */
  chat: Chat;
  /** Optional handler to open the fork lineage tree dialog for this chat. */
  onViewForks?: () => void;
}

/**
 * Card representing a single chat in the chats listing page.
 * Navigates to the chat's URL on click (project-scoped or standalone).
 * Shows a chat type label and an options menu with Move and Delete actions.
 *
 * @param props.chat - The chat to display.
 */
export function ChatCard({ chat, onViewForks }: ChatCardProps) {
  const agentId = chat.agentId;
  const targetHref = getChatHref(chat);

  const formattedDate = useMemo(() => {
    if (!chat.createdAt) return null;
    try {
      const date =
        typeof chat.createdAt === "string"
          ? new Date(chat.createdAt)
          : chat.createdAt;
      if (Number.isNaN(date.getTime())) return null;
      return format(date, "MMM d, yyyy");
    } catch {
      return null;
    }
  }, [chat.createdAt]);

  return (
    <Card className="group hover:bg-muted/50 relative flex h-full min-h-[80px] cursor-pointer flex-col justify-between p-4 transition-colors">
      <div className="flex items-center justify-between gap-4">
        <Link
          href={targetHref}
          className="focus-visible:after:ring-ring flex min-w-0 flex-1 items-center gap-3 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2"
        >
          <div className="bg-primary/10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
            <MessageSquare className="text-primary h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate leading-tight font-semibold">
                {chat.title}
              </h3>
              {chat.access && (
                <Badge variant="secondary" className="shrink-0 text-[10px]">
                  Shared by {chat.access.ownerName}
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground truncate text-xs">
              <span>
                {chat.projectId
                  ? "Project Chat"
                  : agentId
                    ? "Agent Chat"
                    : chat.workflowId
                      ? "Workflow Chat"
                      : "Standalone Chat"}
              </span>
              {formattedDate && (
                <>
                  <span className="text-muted-foreground/40 mx-1">•</span>
                  <span>{formattedDate}</span>
                </>
              )}
            </p>
          </div>
        </Link>
        <div
          className="relative z-10"
          role="group"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <ChatOptions chat={chat} onViewForks={onViewForks} />
        </div>
      </div>
    </Card>
  );
}
