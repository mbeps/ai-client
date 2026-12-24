import type { ChatForkNode } from "@/types/chat/chat-fork";

export interface ForkDividerProps {
  parentFork?: ChatForkNode | null;
  onOpenForksTab?: () => void;
}
