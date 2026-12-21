"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit2,
  GitFork,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MessageDetails } from "@/components/chat/message/message-details";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { prepareMarkdownForCopy } from "@/lib/generative-ui/markdown-ui-utils";
import type { Message } from "@/types/message/message";
import type { ParsedMessageMetadata } from "@/types/message/metadata";

/**
 * Represents message actions props.
 *
 * @author Maruf Bepary
 */
interface MessageActionsProps {
  message: Message;
  isUser: boolean;
  contentToCopy: string;
  onEdit?: (id: string, content: string) => void;
  onDelete?: (id: string) => void;
  onRegenerate?: (id: string) => void;
  onFork?: (id: string) => void;
  isForking?: boolean;
  isStreaming?: boolean;
  forkCount?: number;
  onOpenForksTab?: () => void;
  // Branching props
  siblings: Message[];
  currentSiblingIndex: number;
  onNavigateBranch?: (siblingId: string) => void;
  editContent?: string;
  metadata?: ParsedMessageMetadata;
  hasNoModels?: boolean;
  isModelsLoading?: boolean;
}

/**
 * Action menu for messages (copy, regenerate, fork, edit, delete, and branch navigation).
 * Renders as icon buttons with tooltips in the message bubble hover area.
 * Supports message editing, branching between alternative responses, and artifact preview.
 *
 * @param props.message - The message entity.
 * @param props.isUser - Whether the message is from a user (affects available actions).
 * @param props.contentToCopy - Text content to copy to clipboard.
 * @param props.onEdit - Optional callback to edit the message.
 * @param props.onDelete - Callback to delete the message.
 * @param props.onRegenerate - Optional callback to regenerate an AI response.
 * @param props.siblings - Alternative responses to navigate between (branching).
 * @param props.currentSiblingIndex - Index of the current response in siblings.
 * @param props.onNavigateBranch - Callback to switch to another sibling response.
 * @param props.onShowArtifact - Optional callback to preview an artifact.
 * @param props.metadata - Parsed message metadata for response details display.
 * @author Maruf Bepary
 */
export function MessageActions({
  message,
  isUser,
  contentToCopy,
  onEdit,
  onDelete,
  onRegenerate,
  onFork,
  isForking = false,
  isStreaming = false,
  forkCount = 0,
  onOpenForksTab,
  siblings,
  currentSiblingIndex,
  onNavigateBranch,
  editContent,
  metadata,
  hasNoModels = false,
  isModelsLoading = false,
}: MessageActionsProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      const { text, hadInteractiveUI } = prepareMarkdownForCopy(contentToCopy);
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (hadInteractiveUI) {
        toast.info("Copied text — interactive UI blocks were omitted");
      } else {
        toast.success("Copied to clipboard");
      }
      setTimeout(() => setCopied(false), 2000);
    } catch (_err) {
      toast.error("Failed to copy text");
    }
  };

  return (
    <div className="mt-2 flex items-center gap-2">
      <div className="flex items-center gap-2 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100">
        {/* Branching Navigation */}
        {onNavigateBranch && siblings.length > 1 && (
          <div className="text-muted-foreground mr-2 flex items-center gap-1 text-xs">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous response version"
              className="h-5 w-5"
              disabled={currentSiblingIndex <= 0}
              onClick={() => {
                const prev = siblings[currentSiblingIndex - 1];
                if (prev?.id) onNavigateBranch(prev.id);
              }}
            >
              <ChevronLeft className="h-3 w-3" />
            </Button>
            <span>
              {currentSiblingIndex >= 0 ? currentSiblingIndex + 1 : 1} /{" "}
              {siblings.length}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next response version"
              className="h-5 w-5"
              disabled={
                currentSiblingIndex < 0 ||
                currentSiblingIndex >= siblings.length - 1
              }
              onClick={() => {
                const next = siblings[currentSiblingIndex + 1];
                if (next?.id) onNavigateBranch(next.id);
              }}
            >
              <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground hover:text-foreground h-6 w-6"
              aria-label="Copy markdown"
              onClick={handleCopy}
            >
              {copied ? (
                <Check className="h-3 w-3 text-green-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy markdown</TooltipContent>
        </Tooltip>

        {isUser && onEdit && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground h-6 w-6"
                aria-label="Edit message"
                onClick={() =>
                  onEdit(message.id, editContent ?? message.content)
                }
              >
                <Edit2 className="h-3 w-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit message</TooltipContent>
          </Tooltip>
        )}

        {onDelete && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:bg-destructive hover:text-destructive-foreground h-6 w-6"
                aria-label="Delete message"
                onClick={() => onDelete(message.id)}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete message</TooltipContent>
          </Tooltip>
        )}

        {onFork && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground h-6 w-6"
                aria-label="Fork from here"
                disabled={isForking || isStreaming}
                onClick={() => onFork(message.id)}
              >
                <GitFork className="h-3 w-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Fork from here</TooltipContent>
          </Tooltip>
        )}

        {!isUser && onRegenerate && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground h-6 w-6"
                aria-label="Regenerate response"
                onClick={() => onRegenerate(message.id)}
                disabled={isModelsLoading || hasNoModels}
              >
                <RotateCcw className="h-3 w-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {hasNoModels ? "No models configured" : "Regenerate response"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {forkCount > 0 && onOpenForksTab && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenForksTab}
          aria-label={`View ${forkCount} ${forkCount === 1 ? "fork" : "forks"}`}
          className="text-muted-foreground hover:text-foreground h-6 gap-1 rounded-full px-2 text-[11px] font-medium"
        >
          <GitFork className="h-3 w-3" />
          <span>{forkCount}</span>
        </Button>
      )}

      {!isUser && metadata && (
        <div className="ml-auto flex items-center opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100">
          <MessageDetails createdAt={message.createdAt} metadata={metadata} />
        </div>
      )}
    </div>
  );
}
