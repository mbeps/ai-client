"use client";

import { Bot, FileCode, GitFork, Paperclip, Plus, X } from "lucide-react";
import { renderArtifactIcon } from "@/components/chat/message/canvas-card";
import type { ChatPanelTab } from "@/components/chat/use-chat-artifact-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ArtifactData } from "@/types/artifact/artifact-data";

export interface PanelTabBarProps {
  openTabs: ChatPanelTab[];
  activeTabId: string | null;
  allArtifacts: ArtifactData[];
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onOpenArtifactTab: (artifactId: string) => void;
  onOpenNewTab?: () => void;
  onClosePanel: () => void;
  canOpenForks?: boolean;
  forkCount?: number;
  onOpenForksTab?: () => void;
  canOpenFiles?: boolean;
  fileCount?: number;
  onOpenFilesTab?: () => void;
}

/**
 * Horizontal tab strip for the chat right sidebar with per-tab close buttons
 * and a "+" button to open a new empty tab with available tab options.
 */
export function PanelTabBar({
  openTabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onOpenNewTab,
  onClosePanel,
  forkCount = 0,
  fileCount = 0,
}: PanelTabBarProps) {
  const activeTab = openTabs.find((t) => t.id === activeTabId) ?? null;
  const closeAriaLabel =
    activeTab?.kind === "forks" ||
    activeTab?.kind === "files" ||
    activeTab?.kind === "new" ||
    activeTab?.kind === "scratchpad" ||
    activeTab?.kind === "subagent"
      ? "Close panel"
      : "Close artifact";

  return (
    <div className="bg-muted/40 flex shrink-0 items-center border-b">
      <div
        role="tablist"
        aria-label="Open canvas tabs"
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5 pt-1"
      >
        {openTabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isForks = tab.kind === "forks";
          const isFiles = tab.kind === "files";
          const isNew = tab.kind === "new";
          const isScratchpad = tab.kind === "scratchpad";
          const isSubagent = tab.kind === "subagent";
          const title = isForks
            ? "Forks"
            : isFiles
              ? "Files"
              : isNew
                ? "New tab"
                : isScratchpad
                  ? tab.file.filePath.split("/").pop() || tab.file.filePath
                  : isSubagent
                    ? tab.label
                    : tab.artifact.title || "Artifact";
          const badgeCount = isForks
            ? forkCount > 1
              ? forkCount
              : 0
            : isFiles
              ? fileCount
              : 0;
          return (
            <div
              key={tab.id}
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectTab(tab.id);
                }
              }}
              className={cn(
                "group relative flex max-w-[180px] min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 py-1.5 text-xs transition-colors outline-none",
                "focus-visible:ring-ring focus-visible:ring-2",
                isActive
                  ? "bg-card text-foreground border-border font-medium"
                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground border-transparent",
              )}
            >
              {isForks ? (
                <GitFork className="size-3.5 shrink-0" />
              ) : isFiles ? (
                <Paperclip className="size-3.5 shrink-0" />
              ) : isNew ? (
                <Plus className="size-3.5 shrink-0" />
              ) : isScratchpad ? (
                <FileCode className="size-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
              ) : isSubagent ? (
                <Bot className="size-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
              ) : (
                renderArtifactIcon(tab.artifact.type, "size-3.5 shrink-0")
              )}
              <span className="truncate">{title}</span>
              {badgeCount > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 shrink-0 px-1 py-0 font-mono text-[10px]"
                >
                  {badgeCount}
                </Badge>
              )}
              <button
                type="button"
                aria-label={`Close ${title} tab`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                className={cn(
                  "text-muted-foreground hover:bg-accent hover:text-foreground ml-0.5 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors",
                  isActive
                    ? "opacity-70 hover:opacity-100"
                    : "opacity-0 group-hover:opacity-70 hover:opacity-100",
                )}
              >
                <X className="size-3" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 px-1.5 py-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenNewTab?.()}
              className="text-muted-foreground hover:text-foreground h-7 w-7"
              aria-label="New tab"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>New tab</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClosePanel}
              className="text-muted-foreground hover:text-foreground h-7 w-7"
              aria-label={closeAriaLabel}
            >
              <X className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Close</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
