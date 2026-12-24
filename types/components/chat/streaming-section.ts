import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Citation } from "@/types/chat/citation";
import type { ToolCallState } from "@/types/tool/tool-call";

/**
 * Props for the StreamingSection component.
 */
export interface StreamingSectionProps {
  /** True while the AI is generating a response. */
  isLoading: boolean;
  /** The accumulated text content being streamed, or null if not yet started. */
  streamingContent: string | null;
  /** The accumulated reasoning/thinking tokens being streamed. */
  streamingReasoning: string | null;
  /** True while reasoning tokens are actively streaming. */
  isStreamingReasoning: boolean;
  /** Tool invocations currently in flight. */
  activeToolCalls: ToolCallState[];
  /** Citations extracted from completed search tool calls. */
  streamingCitations: Citation[];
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
  /** Optional chat ID for scratchpad authorization. */
  chatId?: string;
  /** Optional assistant message ID generated during streaming. */
  assistantMessageId?: string | null;
  /** Optional agent name for the header. */
  agentName?: string;
  /** Optional selected model name for the header. */
  selectedModelName?: string;
}
