import type { ChatForkNode } from "@/types/chat/chat-fork";

/** Props for the banner indicating which fork a chat branched from. */
export interface ForkOriginBarProps {
  parentFork: ChatForkNode | null;
  onOpenForksTab: () => void;
}
