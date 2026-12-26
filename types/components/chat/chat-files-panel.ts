import type {
  ChatFileItem,
  ChatFilesSummary,
} from "@/types/lib/chat/collect-chat-files";

/** Props for the panel listing files attached to or generated within a chat. */
export interface ChatFilesPanelProps {
  summary: ChatFilesSummary;
  onDelete?: (item: ChatFileItem) => Promise<void> | void;
}
