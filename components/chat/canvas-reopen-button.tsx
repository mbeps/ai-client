"use client";

import { GitFork, PanelRight, Paperclip } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface CanvasReopenButtonProps {
  onReopen?: () => void;
  showCanvas?: boolean;
  showForks?: boolean;
  forkCount?: number;
  onOpenForks?: () => void;
  showFiles?: boolean;
  fileCount?: number;
  onOpenFiles?: () => void;
}

/**
 * Floating top-right controls to reopen the canvas artifact panel or open
 * the chat's Forks tree tab when the right sidebar is closed.
 */
export function CanvasReopenButton({
  onReopen,
  showCanvas = true,
  showForks = false,
  forkCount = 0,
  onOpenForks,
  showFiles = false,
  fileCount = 0,
  onOpenFiles,
}: CanvasReopenButtonProps) {
  if (!showCanvas && !showForks && !showFiles) return null;

  return (
    <TooltipProvider>
      <div className="absolute top-3 right-3 z-30 flex items-center gap-1.5">
        {showFiles && onOpenFiles && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size={fileCount > 0 ? "sm" : "icon"}
                className="bg-background/80 hover:bg-accent h-7 cursor-pointer gap-1 rounded-md px-2 shadow-xs backdrop-blur-xs transition-colors"
                onClick={onOpenFiles}
                aria-label="Open files"
              >
                <Paperclip className="text-muted-foreground size-3.5" />
                {fileCount > 0 && (
                  <Badge
                    variant="secondary"
                    className="h-4 px-1 py-0 font-mono text-[10px]"
                  >
                    {fileCount}
                  </Badge>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">Files &amp; assets</TooltipContent>
          </Tooltip>
        )}

        {showForks && onOpenForks && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size={forkCount > 1 ? "sm" : "icon"}
                className="bg-background/80 hover:bg-accent h-7 cursor-pointer gap-1 rounded-md px-2 shadow-xs backdrop-blur-xs transition-colors"
                onClick={onOpenForks}
                aria-label="Open forks"
              >
                <GitFork className="text-muted-foreground size-3.5" />
                {forkCount > 1 && (
                  <Badge
                    variant="secondary"
                    className="h-4 px-1 py-0 font-mono text-[10px]"
                  >
                    {forkCount}
                  </Badge>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">Forks</TooltipContent>
          </Tooltip>
        )}

        {showCanvas && onReopen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="bg-background/80 hover:bg-accent size-7 cursor-pointer rounded-md shadow-xs backdrop-blur-xs transition-colors"
                onClick={onReopen}
                aria-label="Open canvas"
              >
                <PanelRight className="text-muted-foreground size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">Open canvas</TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
}
