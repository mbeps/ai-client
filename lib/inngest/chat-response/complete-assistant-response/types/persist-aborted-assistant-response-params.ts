import type { CompletedToolRecord } from "@/lib/inngest/chat-response/chat-response-types";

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
  stagedAttachmentIds: string[];
  stagedAttachmentKeys: string[];
}
