"use client";

import { Bot, FileCode, GitFork, Paperclip, Plus, X } from "lucide-react";
import {
  ARTIFACT_TYPE_LABELS,
  renderArtifactIcon,
} from "@/components/chat/message/canvas-card";
import {
  type ChatPanelTab,
  FILES_TAB_ID,
  FORKS_TAB_ID,
} from "@/components/chat/use-chat-artifact-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
 * and a "+" menu to reopen closed canvas artifacts.
 *
 * ponytail: Uses a plain DropdownMenu for reopening canvases. Ceiling: ~15-20
 * canvases in one chat; upgrade to a searchable Command popover if threads grow larger.
 */
export function PanelTabBar({
  openTabs,
  activeTabId,
  allArtifacts,
  onSelectTab,
  onCloseTab,
  onOpenArtifactTab,
  onClosePanel,
  canOpenForks = false,
  forkCount = 0,
  onOpenForksTab,
  canOpenFiles = false,
  fileCount = 0,
  onOpenFilesTab,
}: PanelTabBarProps) {
  const openIds = new Set(openTabs.map((t) => t.id));
  const closedArtifacts = allArtifacts.filter((a) => !openIds.has(a.id));
  const showForksMenuItem =
    canOpenForks && Boolean(onOpenForksTab) && !openIds.has(FORKS_TAB_ID);
  const showFilesMenuItem =
    canOpenFiles && Boolean(onOpenFilesTab) && !openIds.has(FILES_TAB_ID);
  const activeTab = openTabs.find((t) => t.id === activeTabId) ?? null;
  const closeAriaLabel =
    activeTab?.kind === "forks" ||
    activeTab?.kind === "files" ||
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
          const isScratchpad = tab.kind === "scratchpad";
          const isSubagent = tab.kind === "subagent";
          const title = isForks
            ? "Forks"
            : isFiles
              ? "Files"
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
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-foreground h-7 w-7"
                  aria-label="Open canvas tab"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Open canvas tab</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-60">
            {(showForksMenuItem || showFilesMenuItem) && (
              <>
                {showFilesMenuItem && (
                  <DropdownMenuItem
                    onSelect={() => onOpenFilesTab?.()}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                  >
                    <Paperclip className="size-4 shrink-0" />
                    <span className="font-medium">Files &amp; assets</span>
                    {fileCount > 0 && (
                      <Badge
                        variant="secondary"
                        className="ml-auto px-1.5 py-0 font-mono text-[10px]"
                      >
                        {fileCount}
                      </Badge>
                    )}
                  </DropdownMenuItem>
                )}
                {showForksMenuItem && (
                  <DropdownMenuItem
                    onSelect={() => onOpenForksTab?.()}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                  >
                    <GitFork className="size-4 shrink-0" />
                    <span className="font-medium">Fork tree</span>
                    {forkCount > 1 && (
                      <Badge
                        variant="secondary"
                        className="ml-auto px-1.5 py-0 font-mono text-[10px]"
                      >
                        {forkCount}
                      </Badge>
                    )}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuLabel className="text-xs">
              Thread canvases
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {closedArtifacts.length === 0 ? (
              <DropdownMenuItem disabled className="text-xs">
                All canvases are open
              </DropdownMenuItem>
            ) : (
              closedArtifacts.map((artifact) => (
                <DropdownMenuItem
                  key={artifact.id}
                  onSelect={() => onOpenArtifactTab(artifact.id)}
                  className="flex cursor-pointer items-center gap-2 text-xs"
                >
                  {renderArtifactIcon(artifact.type, "size-4 shrink-0")}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {artifact.title || "Artifact"}
                    </div>
                    <div className="text-muted-foreground text-[10px]">
                      {ARTIFACT_TYPE_LABELS[artifact.type] ?? artifact.type}
                    </div>
                  </div>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>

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
