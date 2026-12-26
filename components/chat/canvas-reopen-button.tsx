"use client";

import { PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Props for {@link CanvasReopenButton}.
 */
interface CanvasReopenButtonProps {
  onReopen: () => void;
}

/**
 * Floating top-right button to open the chat right sidebar when it is closed.
 */
export function CanvasReopenButton({ onReopen }: CanvasReopenButtonProps) {
  return (
    <TooltipProvider>
      <div className="absolute top-3 right-3 z-30">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="bg-background/80 hover:bg-accent size-7 cursor-pointer rounded-md shadow-xs backdrop-blur-xs transition-colors"
              onClick={onReopen}
              aria-label="Open panel"
            >
              <PanelRight className="text-muted-foreground size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Open panel</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}
