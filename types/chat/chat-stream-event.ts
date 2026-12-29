import type { StreamErrorEvent } from "@/types/error/stream-error-event";
import type { PendingApproval } from "@/types/tool/approval";

/** Discriminated union of events emitted over a chat response stream. */
export type ChatStreamEvent =
  | { type: "start"; messageId: string }
  | { type: "text-delta"; text: string }
  | { type: "reasoning-delta"; reasoning: string }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      args: unknown;
      serverName?: string;
    }
  | {
      type: "tool-result";
      toolCallId: string;
      toolName: string;
      result: unknown;
      serverName?: string;
      preliminary?: boolean;
    }
  | {
      type: "tool-approval-required";
      approvals: PendingApproval[];
      round: number;
    }
  | { type: "compacting" }
  | { type: "compacted" }
  | {
      type: "finish";
      finishReason?: string;
      usage?: unknown;
      uiSnapshots?: Record<string, string>;
    }
  | StreamErrorEvent;
