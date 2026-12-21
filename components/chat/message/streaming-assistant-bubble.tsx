"use client";

import { useMemo } from "react";
import { AssistantMessageBody } from "@/components/chat/message/assistant-message-body";
import { CitationsList } from "@/components/chat/message/citations-list";
import { MessageHeader } from "@/components/chat/message/message-bubble-header";
import { MessageTimelineSection } from "@/components/chat/message/message-timeline-section";
import { SITE_CONFIG } from "@/config/site";
import { extractMessageArtifacts } from "@/lib/chat/extract-message-artifacts";
import { extractMessageDownloads } from "@/lib/chat/extract-message-downloads";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Citation } from "@/types/chat/citation";
import type { DownloadItem } from "@/types/download/download-item";
import type { ToolCallState } from "@/types/tool/tool-call";

const EMPTY_ARTIFACTS: ArtifactData[] = [];
const EMPTY_DOWNLOADS: DownloadItem[] = [];

/**
 * Props for the StreamingAssistantBubble component.
 *
 * @author Maruf Bepary
 */
export interface StreamingAssistantBubbleProps {
  /** Optional chat ID for scratchpad authorization. */
  chatId?: string;
  /** The accumulated streaming content. */
  content: string;
  /** Accumulated reasoning tokens. */
  reasoning?: string;
  /** Whether reasoning is currently streaming. */
  isStreamingReasoning?: boolean;
  /** Real-time in-flight tool calls. */
  activeToolCalls?: ToolCallState[];
  /** Citations gathered during search tool calls. */
  streamingCitations?: Citation[];
  /** Callback to toggle a canvas artifact. */
  onToggleArtifact?: (artifact: ArtifactData) => void;
  /** Callback to open a turn's scratchpad in the right sidebar. */
  onOpenScratchpad?: (messageId: string, chatId?: string) => void;
  /** Callback to open a subagent trace in the right sidebar. */
  onOpenSubagent?: (
    toolCallId: string,
    meta?: { messageId?: string; chatId?: string; label?: string },
  ) => void;
  /** Active subagent tool call id if a subagent tab is currently open. */
  activeSubagentToolCallId?: string | null;
  /** Active artifact id if canvas is currently open. */
  activeArtifactId?: string | null;
  /** Whether canvas panel is currently open. */
  isCanvasOpen?: boolean;
  /** Optional assistant message ID generated during streaming. */
  assistantMessageId?: string | null;
  /** Optional agent name for the header. */
  agentName?: string;
  /** Optional selected model name for the header. */
  selectedModelName?: string;
}

/**
 * Dedicated presentation component for an active in-flight assistant response.
 * Renders the assistant header, timeline section, message body, and citations
 * without constructing a fake Message object or dummy callback handlers.
 *
 * @param props - Presentation and streaming data.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function StreamingAssistantBubble({
  chatId,
  content,
  reasoning,
  isStreamingReasoning,
  activeToolCalls,
  streamingCitations = [],
  onToggleArtifact,
  onOpenScratchpad,
  onOpenSubagent,
  activeSubagentToolCallId,
  activeArtifactId,
  isCanvasOpen,
  assistantMessageId,
  agentName,
  selectedModelName,
}: StreamingAssistantBubbleProps) {
  const messageId = assistantMessageId || "streaming";

  const toolArtifacts = useMemo(() => {
    if (!activeToolCalls || activeToolCalls.length === 0) {
      return EMPTY_ARTIFACTS;
    }
    return extractMessageArtifacts(
      { id: messageId, role: "assistant", content: "", metadata: null },
      activeToolCalls,
    );
  }, [messageId, activeToolCalls]);

  const mermaidArtifacts = useMemo(() => {
    if (!content.includes("```mermaid")) {
      return EMPTY_ARTIFACTS;
    }
    return extractMessageArtifacts({
      id: messageId,
      role: "assistant",
      content,
      metadata: null,
    });
  }, [messageId, content]);

  const messageArtifacts = useMemo(() => {
    if (mermaidArtifacts.length === 0) return toolArtifacts;
    if (toolArtifacts.length === 0) return mermaidArtifacts;
    const seen = new Set(toolArtifacts.map((a) => a.content.trim()));
    return [
      ...toolArtifacts,
      ...mermaidArtifacts.filter((a) => !seen.has(a.content.trim())),
    ];
  }, [toolArtifacts, mermaidArtifacts]);

  const toolDownloads = useMemo(() => {
    if (!activeToolCalls || activeToolCalls.length === 0) {
      return EMPTY_DOWNLOADS;
    }
    return extractMessageDownloads(
      { id: messageId, role: "assistant", content: "", metadata: null },
      activeToolCalls,
    );
  }, [messageId, activeToolCalls]);

  const markdownDownloads = useMemo(() => {
    if (!content.includes("http")) {
      return EMPTY_DOWNLOADS;
    }
    return extractMessageDownloads({
      id: messageId,
      role: "assistant",
      content,
      metadata: null,
    });
  }, [messageId, content]);

  const messageDownloads = useMemo(() => {
    if (markdownDownloads.length === 0) return toolDownloads;
    if (toolDownloads.length === 0) return markdownDownloads;
    const seenUrls = new Set(toolDownloads.map((d) => d.url));
    const uniqueMarkdown = markdownDownloads.filter(
      (d) => !seenUrls.has(d.url),
    );
    return [
      ...toolDownloads,
      ...uniqueMarkdown.map((d, idx) => ({
        ...d,
        id: `${messageId}-dl-${toolDownloads.length + idx}`,
      })),
    ];
  }, [messageId, toolDownloads, markdownDownloads]);

  return (
    <div
      data-testid="streaming-assistant-bubble"
      className="group bg-muted/30 flex w-full flex-col gap-2 rounded-lg p-4"
    >
      <MessageHeader
        isUser={false}
        agentName={
          agentName ?? selectedModelName ?? SITE_CONFIG.DEFAULT_ASSISTANT_NAME
        }
      />

      <div className="flex-1 overflow-hidden">
        <div className="text-sm">
          <MessageTimelineSection
            isUser={false}
            reasoning={reasoning}
            isStreamingReasoning={isStreamingReasoning}
            toolData={null}
            activeToolCalls={activeToolCalls}
            messageId={messageId}
            chatId={chatId}
            onOpenScratchpad={onOpenScratchpad}
            onOpenSubagent={onOpenSubagent}
            activeSubagentToolCallId={activeSubagentToolCallId}
          />

          <AssistantMessageBody
            messageArtifacts={messageArtifacts}
            messageDownloads={messageDownloads}
            content={content}
            isCanvasOpen={isCanvasOpen}
            activeArtifactId={activeArtifactId}
            onToggleArtifact={onToggleArtifact}
            isStreaming={true}
          />

          <CitationsList citations={streamingCitations} />
        </div>
      </div>
    </div>
  );
}
