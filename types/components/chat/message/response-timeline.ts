import type { ToolCall } from "@/types/chat/tool-call";
import type { ToolResult } from "@/types/chat/tool-result";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Properties for the ResponseTimeline trace view container.
 */
export interface ResponseTimelineProps {
  reasoning?: string;
  isStreamingReasoning?: boolean;
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
  activeToolCalls?: ToolCallState[];
  pendingApprovals?: PendingApproval[];
  messageId?: string;
  chatId?: string;
  onOpenScratchpad?: (messageId: string, chatId?: string) => void;
  onOpenSubagent?: (
    toolCallId: string,
    meta?: { messageId?: string; chatId?: string; label?: string },
  ) => void;
  activeSubagentToolCallId?: string | null;
}
