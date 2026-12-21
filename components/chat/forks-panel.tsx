"use client";

import { formatDistanceToNow } from "date-fns";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  GitFork,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildForkTree, type ForkTreeNode } from "@/lib/chat/build-fork-tree";
import { getChatHref } from "@/lib/chat/get-chat-href";
import { cn } from "@/lib/utils";
import type { ChatForkNode } from "@/types/chat/chat-fork";

export interface ForksPanelProps {
  currentChatId: string;
  forks: ChatForkNode[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onDuplicateChat: () => void;
  isDuplicating?: boolean;
  /** Hides the panel header when hosted inside a dialog with its own header/footer. */
  hideHeader?: boolean;
}

function collectDefaultExpandedIds(
  roots: ForkTreeNode[],
  currentChatId: string,
): Set<string> {
  const expanded = new Set<string>();
  const walk = (node: ForkTreeNode): boolean => {
    let containsCurrent = node.id === currentChatId;
    for (const child of node.children) {
      if (walk(child)) {
        containsCurrent = true;
      }
    }
    if (node.children.length > 0 && containsCurrent) {
      expanded.add(node.id);
    }
    return containsCurrent;
  };
  for (const root of roots) {
    if (root.children.length > 0) {
      expanded.add(root.id);
    }
    walk(root);
  }
  return expanded;
}

interface ForkTreeItemProps {
  node: ForkTreeNode;
  currentChatId: string;
  depth: number;
  isLast: boolean;
  expandedIds: Set<string>;
  onToggleExpand: (id: string) => void;
}

function ForkTreeItem({
  node,
  currentChatId,
  depth,
  isLast,
  expandedIds,
  onToggleExpand,
}: ForkTreeItemProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const isCurrent = node.id === currentChatId;
  const updatedLabel = formatDistanceToNow(new Date(node.updatedAt), {
    addSuffix: true,
  });

  const rowContent = (
    <>
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isCurrent ? "bg-primary" : "bg-muted-foreground/50",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "truncate text-xs leading-tight",
              isCurrent
                ? "text-foreground font-semibold"
                : "text-foreground/90 font-medium",
            )}
          >
            {node.title}
          </span>
          {isCurrent && (
            <Badge
              variant="secondary"
              className="h-4 shrink-0 px-1.5 py-0 text-[10px]"
            >
              Current
            </Badge>
          )}
        </div>
        <div className="text-muted-foreground truncate text-[10px]">
          {updatedLabel}
        </div>
      </div>
    </>
  );

  return (
    <li role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined}>
      <div
        className={cn(
          "relative flex items-center gap-1 rounded-md py-1 pr-2 transition-colors",
          depth > 0 && "pl-5",
          isCurrent ? "bg-accent/70" : "hover:bg-muted/60",
        )}
      >
        {depth > 0 && (
          <>
            <span
              aria-hidden="true"
              className={cn(
                "border-border/70 pointer-events-none absolute top-0 left-2 w-px border-l",
                isLast ? "h-1/2" : "h-full",
              )}
            />
            <span
              aria-hidden="true"
              className="border-border/70 pointer-events-none absolute top-1/2 left-2 w-2.5 border-t"
            />
          </>
        )}

        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(node.id)}
            aria-label={isExpanded ? "Collapse branch" : "Expand branch"}
            className="text-muted-foreground hover:text-foreground hover:bg-accent flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors"
          >
            {isExpanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden="true" />
        )}

        {isCurrent ? (
          <div
            aria-current="page"
            className="flex min-w-0 flex-1 items-center gap-2 py-0.5"
          >
            {rowContent}
          </div>
        ) : (
          <Link
            href={getChatHref(node)}
            className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 rounded-sm py-0.5 outline-none focus-visible:ring-2"
          >
            {rowContent}
          </Link>
        )}
      </div>

      {hasChildren && isExpanded && (
        <ul
          role="group"
          className={cn("relative", depth > 0 && "ml-5")}
          data-testid={`fork-group-${node.id}`}
        >
          {depth > 0 && !isLast && (
            <span
              aria-hidden="true"
              className="border-border/70 pointer-events-none absolute top-0 -left-3 h-full w-px border-l"
            />
          )}
          {node.children.map((child, idx) => (
            <ForkTreeItem
              key={child.id}
              node={child}
              currentChatId={currentChatId}
              depth={depth + 1}
              isLast={idx === node.children.length - 1}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * VS Code-style collapsible tree panel showing all chats in the active chat's
 * fork lineage family.
 */
export function ForksPanel({
  currentChatId,
  forks,
  isLoading,
  error,
  onRetry,
  onDuplicateChat,
  isDuplicating = false,
  hideHeader = false,
}: ForksPanelProps) {
  const roots = useMemo(() => buildForkTree(forks), [forks]);
  const defaultExpanded = useMemo(
    () => collectDefaultExpandedIds(roots, currentChatId),
    [roots, currentChatId],
  );
  const [userOverrides, setUserOverrides] = useState<Map<string, boolean>>(
    () => new Map(),
  );

  const expandedIds = useMemo(() => {
    const merged = new Set(defaultExpanded);
    for (const [id, isOpen] of userOverrides) {
      if (isOpen) {
        merged.add(id);
      } else {
        merged.delete(id);
      }
    }
    return merged;
  }, [defaultExpanded, userOverrides]);

  const handleToggleExpand = (id: string) => {
    setUserOverrides((prev) => {
      const next = new Map(prev);
      next.set(id, !expandedIds.has(id));
      return next;
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!hideHeader && (
        <div className="bg-muted/30 flex shrink-0 items-center justify-between border-b px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <GitFork className="text-muted-foreground size-4 shrink-0" />
            <h3 className="truncate text-sm font-semibold">Forks</h3>
            {forks.length > 1 && (
              <Badge
                variant="secondary"
                className="h-4 px-1.5 py-0 font-mono text-[10px]"
              >
                {forks.length}
              </Badge>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDuplicateChat}
            disabled={isDuplicating}
            className="h-7 gap-1.5 px-2.5 text-xs"
          >
            {isDuplicating ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Copy className="size-3.5" />
            )}
            Duplicate
          </Button>
        </div>
      )}

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        {isLoading ? (
          <div className="text-muted-foreground flex h-32 items-center justify-center gap-2 text-xs">
            <Loader2 className="size-4 animate-spin" />
            <span>Loading fork tree...</span>
          </div>
        ) : error ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 text-center">
            <p className="text-muted-foreground text-xs">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              className="h-7 gap-1.5 text-xs"
            >
              <RefreshCw className="size-3.5" />
              Retry
            </Button>
          </div>
        ) : forks.length <= 1 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <div className="bg-muted flex size-10 items-center justify-center rounded-full">
              <GitFork className="text-muted-foreground size-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">No forks yet</p>
              <p className="text-muted-foreground max-w-[260px] text-xs">
                Hover any message in this chat and click Fork to branch off a
                new conversation.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onDuplicateChat}
              disabled={isDuplicating}
              className="h-8 gap-1.5 text-xs"
            >
              <Copy className="size-3.5" />
              Duplicate Chat
            </Button>
          </div>
        ) : (
          <ul
            role="tree"
            aria-label="Fork lineage tree"
            className="space-y-0.5"
          >
            {roots.map((root, idx) => (
              <ForkTreeItem
                key={root.id}
                node={root}
                currentChatId={currentChatId}
                depth={0}
                isLast={idx === roots.length - 1}
                expandedIds={expandedIds}
                onToggleExpand={handleToggleExpand}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
