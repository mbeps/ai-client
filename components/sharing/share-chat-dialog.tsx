"use client";

import { SharingPanel } from "@/components/sharing/sharing-panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-is-mobile";

/**
 * Props for {@link ShareChatDialog}.
 */
interface ShareChatDialogProps {
  chatId: string;
  chatTitle: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Responsive dialog (Dialog on desktop, Drawer on mobile) for managing
 * who a chat is shared with.
 */
export function ShareChatDialog({
  chatId,
  chatTitle,
  open,
  onOpenChange,
}: ShareChatDialogProps) {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} autoFocus>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Share chat</DrawerTitle>
            <DrawerDescription className="truncate">
              {chatTitle}
            </DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-6">
            <SharingPanel kind="chat" id={chatId} />
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share chat</DialogTitle>
          <DialogDescription className="truncate">
            {chatTitle}
          </DialogDescription>
        </DialogHeader>
        <SharingPanel kind="chat" id={chatId} />
      </DialogContent>
    </Dialog>
  );
}
