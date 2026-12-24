import type { ChatRow } from "@/types/chat/chat-row";
import type { DbTransaction } from "@/types/db/db-transaction";
import type { MessageRow } from "@/types/message/message-row";

export interface CloneChatWithMessagesParams {
  tx: DbTransaction;
  userId: string;
  sourceChat: ChatRow;
  sourceMessages: MessageRow[];
  currentLeafSourceId: string | null;
  title: string;
  forkedFromChatId: string | null;
  forkedFromMessageId: string | null;
  forkGroupId: string | null;
}
