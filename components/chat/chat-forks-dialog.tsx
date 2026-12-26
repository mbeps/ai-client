"use client";

import { Copy, GitFork, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ForksPanel } from "@/components/chat/forks-panel";
import { useChatForks } from "@/components/chat/use-chat-forks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { getChatHref } from "@/lib/chat/get-chat-href";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Props for {@link ChatForksDialog}.
 */
interface ChatForksDialogProps {
  chat: Chat | null;
  onClose: () => void;
}

/**
 * Adaptive dialog/drawer displaying the VS Code-style fork lineage tree for a
 * specific chat directly from the /chats listing page.
 */
export function ChatForksDialog({ chat, onClose }: ChatForksDialogProps) {
  const router = useRouter();
  const isMobile = useIsMobile();
  const duplicateChatDb = useAppStore((state) => state.duplicateChatDb);
  const [isDuplicating, setIsDuplicating] = useState(false);

  const { forks, isLoading, error, refreshForks } = useChatForks(
    chat?.id ?? "",
    chat?.forkedFromChatId,
    Boolean(chat?.workflowId),
  );

  const handleDuplicate = async () => {
    if (!chat || isDuplicating) return;
    setIsDuplicating(true);
    try {
      const res = await duplicateChatDb(chat.id);
      if (res.ok) {
        toast.success("Chat duplicated");
        onClose();
        router.push(getChatHref(res.value));
      } else {
        toast.error(res.error.message || "Failed to duplicate chat");
      }
    } finally {
      setIsDuplicating(false);
    }
  };

  return (
    <ResponsiveDialog
      open={Boolean(chat)}
      onOpenChange={(open) => !open && onClose()}
    >
      <ResponsiveDialogContent
        className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 md:max-h-[600px] md:max-w-lg"
        onOpenAutoFocus={(event) => {
          if (isMobile) {
            event.preventDefault();
            (event.target as HTMLElement).focus();
          }
        }}
      >
        <ResponsiveDialogHeader className="border-b px-4 py-3.5 pr-12">
          <div className="flex items-center gap-2">
            <GitFork className="text-muted-foreground size-4 shrink-0" />
            <ResponsiveDialogTitle className="text-base font-semibold">
              Forks
            </ResponsiveDialogTitle>
            {forks.length > 1 && (
              <Badge
                variant="secondary"
                className="h-4 px-1.5 py-0 font-mono text-[10px]"
              >
                {forks.length}
              </Badge>
            )}
          </div>
          <ResponsiveDialogDescription className="sr-only">
            Browse and navigate between forked conversations for{" "}
            {chat?.title ?? "this chat"}.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {chat && (
          <div className="flex min-h-[200px] flex-1 flex-col overflow-hidden">
            <ForksPanel
              currentChatId={chat.id}
              forks={forks}
              isLoading={isLoading}
              error={error}
              onRetry={refreshForks}
              onDuplicateChat={() => void handleDuplicate()}
              isDuplicating={isDuplicating}
              hideHeader
            />
          </div>
        )}

        <ResponsiveDialogFooter className="bg-muted/20 flex shrink-0 flex-row items-center justify-end gap-2 border-t px-4 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleDuplicate()}
            disabled={isDuplicating}
            className="gap-1.5"
          >
            {isDuplicating ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Copy className="size-3.5" />
            )}
            Duplicate
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onClose}
            className="gap-1.5 px-5"
          >
            <X className="size-4" />
            Dismiss
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
