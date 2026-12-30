import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

/** Parameters for persisting partial output when an assistant stream is aborted. */
export interface PersistAbortedAssistantResponseParams {
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  resolvedModelId: string;
  accumulatedText: string;
  accumulatedReasoning: string;
  completedTools: CompletedToolRecord[];
  isUpdate?: boolean;
  userId?: string;
  stoppedRunId?: string;
  stagedAttachmentIds: string[];
  stagedAttachmentKeys: string[];
}
