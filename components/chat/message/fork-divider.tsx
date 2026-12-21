"use client";

import { GitFork } from "lucide-react";
import Link from "next/link";
import { getChatHref } from "@/lib/chat/get-chat-href";
import type { ChatForkNode } from "@/types/chat/chat-fork";

export interface ForkDividerProps {
  parentFork?: ChatForkNode | null;
  onOpenForksTab?: () => void;
}

/**
 * Inline horizontal pill divider rendered immediately after the fork-point
 * message inside a forked chat. Mirrors CompactionDivider's visual grammar.
 */
export function ForkDivider({ parentFork, onOpenForksTab }: ForkDividerProps) {
  return (
    <div className="my-4 w-full px-4">
      <div className="flex items-center gap-3">
        <div className="bg-border h-px flex-1" />
        <div className="bg-muted/40 border-border/70 flex min-w-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
          <GitFork className="text-muted-foreground size-3.5 shrink-0" />
          {parentFork ? (
            <span className="text-muted-foreground truncate leading-tight">
              Forked from{" "}
              <Link
                href={getChatHref(parentFork)}
                className="text-foreground font-medium underline-offset-2 hover:underline"
              >
                {parentFork.title}
              </Link>
            </span>
          ) : (
            <span className="text-foreground font-medium">Forked here</span>
          )}
          {onOpenForksTab && (
            <>
              <span className="text-muted-foreground/50" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onOpenForksTab}
                className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer font-medium underline-offset-2 hover:underline"
              >
                View tree
              </button>
            </>
          )}
        </div>
        <div className="bg-border h-px flex-1" />
      </div>
    </div>
  );
}
