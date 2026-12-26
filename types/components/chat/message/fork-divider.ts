import type { ChatForkNode } from "@/types/chat/chat-fork";

/** Props for the inline divider marking where a chat was forked. */
export interface ForkDividerProps {
  parentFork?: ChatForkNode | null;
  onOpenForksTab?: () => void;
}
