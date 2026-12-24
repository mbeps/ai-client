import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

/**
 * Mutable state tracker for stream text, reasoning, and completed tools.
 */
export interface ExecutionAccumulator {
  accumulatedText: string;
  accumulatedReasoning: string;
  completedTools: CompletedToolRecord[];
  stagedAttachmentIds: string[];
  stagedAttachmentKeys: string[];
}
