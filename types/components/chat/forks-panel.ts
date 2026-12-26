import type { ChatForkNode } from "@/types/chat/chat-fork";

/** Props for the chat forks panel listing derived branches and duplication actions. */
export interface ForksPanelProps {
  currentChatId: string;
  forks: ChatForkNode[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onDuplicateChat: () => void;
  isDuplicating?: boolean;
  /** Hides the panel header when hosted inside a dialog with its own header/footer. */
  hideHeader?: boolean;
}
