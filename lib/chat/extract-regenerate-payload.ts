import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";

/**
 * Extracts prompt info from a single metadata parse.
 *
 * @param parentMsg - Target parent msg
 * @returns The resolved result
 * @author Maruf Bepary
 */
function extractPromptInfo(parentMsg: Message) {
  const meta = parseMessageMetadata(parentMsg.metadata);
  const promptMeta = meta.promptMeta;
  return {
    userContent: promptMeta?.userContent || parentMsg.content,
    promptIds: promptMeta?.promptIds ?? meta.promptIds,
    assistantId: meta.assistantId,
    meta,
  };
}

/**
 * Extracts regenerate payload.
 *
 * @param parentMsg - Target parent msg
 * @returns The resolved result
 * @author Maruf Bepary
 */
function extractRegeneratePayload(parentMsg: Message) {
  const { userContent, promptIds, assistantId, meta } =
    extractPromptInfo(parentMsg);

  return {
    userContent,
    model: meta.modelId || "",
    serverIds: meta.selectedServerIds || [],
    toolIds: meta.selectedTools || [],
    promptIds,
    assistantId,
    selectedKbIds: meta.selectedKbIds || [],
    selectedSkillIds: meta.selectedSkillIds || [],
    subagentsEnabled: meta.subagentsEnabled,
    subagentModelId: meta.subagentModelId,
    subagentIds: meta.subagentIds,
    reasoningEffort: meta.reasoningEffort,
    approvalMode: meta.approvalMode,
  };
}

/**
 * Resolves regenerate payload.
 *
 * @param chat - Target chat
 * @param assistantMessageId - Target assistant message id
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function resolveRegeneratePayload(
  chat?: Chat,
  assistantMessageId?: string,
) {
  if (!chat || !assistantMessageId) return null;
  const msg = chat.messages[assistantMessageId];
  if (msg?.role !== "assistant" || !msg.parentId) return null;
  const parentMsg = chat.messages[msg.parentId];
  if (!parentMsg) return null;
  return {
    parentMsg,
    payload: extractRegeneratePayload(parentMsg),
  };
}
