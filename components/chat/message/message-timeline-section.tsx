"use client";

import { ResponseTimeline } from "@/components/chat/message/response-timeline";
import type { ParsedMessageMetadata } from "@/types/message/metadata";
import type { PendingApproval } from "@/types/tool/approval";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Represents message timeline section props.
 *
 * @author Maruf Bepary
 */
interface MessageTimelineSectionProps {
  isUser: boolean;
  reasoning?: string;
  isStreamingReasoning?: boolean;
  toolData: ParsedMessageMetadata["toolData"];
  activeToolCalls?: ToolCallState[];
  pendingApprovals?: PendingApproval[];
  messageId: string;
  chatId?: string;
  onOpenScratchpad?: (messageId: string, chatId?: string) => void;
  onOpenSubagent?: (
    toolCallId: string,
    meta?: { messageId?: string; chatId?: string; label?: string },
  ) => void;
  activeSubagentToolCallId?: string | null;
}

/**
 * Renders the message timeline section component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function MessageTimelineSection({
  isUser,
  reasoning,
  isStreamingReasoning,
  toolData,
  activeToolCalls,
  pendingApprovals,
  messageId,
  chatId,
  onOpenScratchpad,
  onOpenSubagent,
  activeSubagentToolCallId,
}: MessageTimelineSectionProps) {
  if (isUser) return null;
  return (
    <ResponseTimeline
      reasoning={reasoning}
      isStreamingReasoning={isStreamingReasoning}
      toolCalls={toolData?.toolCalls}
      toolResults={toolData?.toolResults}
      activeToolCalls={activeToolCalls}
      pendingApprovals={pendingApprovals}
      messageId={messageId}
      chatId={chatId}
      onOpenScratchpad={onOpenScratchpad}
      onOpenSubagent={onOpenSubagent}
      activeSubagentToolCallId={activeSubagentToolCallId}
    />
  );
}
