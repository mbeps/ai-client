"use client";

import { Check, Copy, FileCode, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ScratchpadFile } from "@/actions/subagents/get-scratchpad";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_PREVIEW_CHARS = 100_000;

export interface ScratchpadPanelProps {
  file: ScratchpadFile;
  onRefresh?: () => Promise<void> | void;
}

/**
 * Right-sidebar single-file viewer for a subagent scratchpad document.
 * Each scratchpad file opens in its own tab inside ArtifactPanel.
 *
 * @author Maruf Bepary
 */
export function ScratchpadPanel({ file, onRefresh }: ScratchpadPanelProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      toast.success(`Copied ${file.filePath} to clipboard`);
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = setTimeout(() => {
        copyTimeoutRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      toast.error("Failed to copy content");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-muted/30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileCode className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
          <span className="truncate font-mono text-xs font-semibold">
            {file.filePath}
          </span>
          <Badge
            variant="outline"
            className="h-4 shrink-0 px-1.5 py-0 font-mono text-[10px] uppercase"
          >
            {file.writtenByRole}
          </Badge>
          <Badge
            variant="secondary"
            className="h-4 shrink-0 px-1.5 py-0 font-mono text-[10px]"
          >
            v{file.version}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onRefresh && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
              className="text-muted-foreground h-7 gap-1.5 px-2 text-xs"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
              />
              Refresh
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="h-7 gap-1.5 px-2 text-xs"
          >
            {copied ? (
              <Check className="text-success h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>

      <div className="bg-background flex-1 overflow-auto p-5">
        {file.content.length > MAX_PREVIEW_CHARS ? (
          <>
            <div className="bg-muted/50 text-muted-foreground mb-3 rounded-md border px-3 py-2 text-xs">
              Preview truncated at 100,000 characters (full content available
              via Copy).
            </div>
            <pre className="font-mono text-xs break-words whitespace-pre-wrap">
              {file.content.slice(0, MAX_PREVIEW_CHARS)}
            </pre>
          </>
        ) : (
          <MarkdownRenderer content={file.content} />
        )}
      </div>
    </div>
  );
}
