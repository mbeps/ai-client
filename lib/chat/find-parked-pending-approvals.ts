import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import type { Message } from "@/types/message/message";
import type { PendingApproval } from "@/types/tool/approval";

/**
 * Finds parked pending tool approvals on the latest assistant message in a thread.
 *
 * @param thread - Ordered conversation thread messages
 * @returns Parked approval metadata and assistant message ID, or null if none
 */
export function findParkedPendingApprovals(thread: Message[]): {
  messageId: string;
  approvals: PendingApproval[];
} | null {
  for (let i = thread.length - 1; i >= 0; i--) {
    const msg = thread[i];
    if (msg.role !== "assistant") continue;
    const meta = parseMessageMetadata(msg.metadata);
    if (meta.pendingApprovals.length > 0) {
      return {
        messageId: msg.id,
        approvals: meta.pendingApprovals,
      };
    }
    break;
  }
  return null;
}
