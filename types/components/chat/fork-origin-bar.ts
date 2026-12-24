import type { ChatForkNode } from "@/types/chat/chat-fork";

export interface ForkOriginBarProps {
  parentFork: ChatForkNode | null;
  onOpenForksTab: () => void;
}
