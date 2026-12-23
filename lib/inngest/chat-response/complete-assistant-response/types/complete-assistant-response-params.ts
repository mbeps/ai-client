import type { LanguageModelUsage, ToolSet } from "ai";
import type { ChatStreamEvent } from "@/lib/inngest/chat-channel";
import type { CompletedToolRecord } from "@/lib/inngest/chat-response/chat-response-types";

/**
 * Represents complete assistant response params.
 *
 * @author Maruf Bepary
 */
export interface CompleteAssistantResponseParams {
  userId?: string;
  chatId: string;
  assistantMessageId: string;
  userMessageId: string;
  accumulatedText: string;
  accumulatedReasoning: string;
  resolvedModelId: string;
  completedTools: CompletedToolRecord[];
  allTools?: ToolSet;
  toolSourceMap: Record<string, string>;
  safeFinishReason: Promise<string>;
  safeUsage: Promise<LanguageModelUsage | undefined>;
  abortSignal: AbortSignal;
  emit: (data: ChatStreamEvent) => Promise<void>;
  isUpdate?: boolean;
  toolApproval?: Record<string, unknown>;
  stagedAttachmentIds: string[];
  stagedAttachmentKeys: string[];
}
