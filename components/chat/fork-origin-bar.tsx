"use client";

import { GitFork } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getChatHref } from "@/lib/chat/get-chat-href";
import type { ChatForkNode } from "@/types/chat/chat-fork";

export interface ForkOriginBarProps {
  parentFork: ChatForkNode | null;
  onOpenForksTab: () => void;
}

/**
 * Slim context bar displayed below AgentBar when the active chat was forked
 * from another chat.
 */
export function ForkOriginBar({
  parentFork,
  onOpenForksTab,
}: ForkOriginBarProps) {
  return (
    <div className="bg-muted/30 border-border/60 flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-xs md:px-8">
      <div className="text-muted-foreground flex min-w-0 items-center gap-1.5">
        <GitFork className="size-3.5 shrink-0" />
        <span className="shrink-0">Forked from</span>
        {parentFork ? (
          <Link
            href={getChatHref(parentFork)}
            className="text-foreground truncate leading-tight font-medium underline-offset-2 hover:underline"
          >
            {parentFork.title}
          </Link>
        ) : (
          <span className="text-foreground truncate leading-tight font-medium">
            original chat
          </span>
        )}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onOpenForksTab}
        className="text-muted-foreground hover:text-foreground h-6 shrink-0 px-2 text-xs"
      >
        View tree
      </Button>
    </div>
  );
}
