import type {
  ChatFileItem,
  ChatFilesSummary,
} from "@/types/lib/chat/collect-chat-files";

export interface ChatFilesPanelProps {
  summary: ChatFilesSummary;
  onDelete?: (item: ChatFileItem) => Promise<void> | void;
}
