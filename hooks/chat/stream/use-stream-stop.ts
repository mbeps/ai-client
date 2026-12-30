import { persistMessage } from "@/actions/chats/persist-message";
import { ROUTES } from "@/config/routes";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { clearInflightState } from "@/hooks/chat/stream/use-stream-inflight-state";
import { interruptSubagentResult } from "@/lib/chat/interrupt-subagent-result";
import { buildAssistantFinishMetadata } from "@/lib/chat/stream/build-assistant-finish-metadata";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";
import type { AddMessageParams } from "@/types/chat/add-message-params";
import type { StreamRefsObject } from "@/types/hooks/chat/stream/use-stream-types";
import type { ToolCallState } from "@/types/tool/tool-call";

const log = getLogger(["app", "chat", "stream"]);

/**
 * Searches messages for the most recent valid model ID stored in assistant metadata.
 *
 * @param messages - Map of messages in active chat
 * @returns Found model string or null
 * @author Maruf Bepary
 */
function findPriorAssistantModel(
  messages?: Record<string, { role: string; metadata?: string | null }>,
): string | null {
  if (!messages) return null;
  for (const msg of Object.values(messages)) {
    if (msg.role !== "assistant" || !msg.metadata) continue;
    try {
      const parsed = JSON.parse(msg.metadata);
      if (parsed.model) return parsed.model;
    } catch {}
  }
  return null;
}

/**
 * Resolves the active model ID when stopping an in-flight stream.
 * Falls back to prior chat messages or user settings default chat model
 * if the stream was rejoined without a locally tracked model ID.
 *
 * @param pendingModel - Currently tracked model ID on pending ref
 * @param currentChat - Chat model with active messages
 * @returns Resolved model string
 * @author Maruf Bepary
 */
function resolveModelForStop(
  pendingModel: string | undefined,
  currentChat?: {
    messages?: Record<string, { role: string; metadata?: string | null }>;
  },
): string {
  if (pendingModel) return pendingModel;

  const priorModel = findPriorAssistantModel(currentChat?.messages);
  if (priorModel) return priorModel;

  const defaultChatModelId =
    useAppStore.getState().userSettings?.defaultChatModelId;
  return defaultChatModelId ?? "";
}

/**
 * Resolves the parent user message ID when stopping an in-flight stream.
 *
 * @param pendingUserMsgId - Currently tracked user message ID
 * @param currentChat - Chat model with active leaf pointer
 * @returns Resolved message ID or null
 * @author Maruf Bepary
 */
function resolveUserMessageIdForStop(
  pendingUserMsgId: string | null,
  currentChat?: {
    currentLeafId?: string | null;
    messages: Record<string, { role: string; parentId?: string | null }>;
  },
): string | null {
  if (pendingUserMsgId) return pendingUserMsgId;
  const leafId = currentChat?.currentLeafId;
  if (!leafId) return null;
  const leafMsg = currentChat.messages[leafId];
  if (leafMsg?.role === "user") {
    return leafId;
  }
  if (leafMsg?.role === "assistant" && leafMsg.parentId) {
    return leafMsg.parentId;
  }
  return null;
}

/**
 * Handles user cancellation of in-flight stream generation.
 *
 * @param chatId - Active chat ID
 * @param addMessage - Store callback to commit partial message
 * @param resetStreamingState - State reset callback
 * @param refs - Mutable stream refs bundle
 * @author Maruf Bepary
 */
export async function executeStopStream(
  chatId: string,
  addMessage: (chatId: string, msg: AddMessageParams) => void,
  resetStreamingState: () => void,
  refs: StreamRefsObject,
) {
  const pendingTurn = refs.pendingRef.current;
  try {
    const response = await fetch(ROUTES.API.CHAT_STOP.path, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId }),
    });
    // An accepted remote stop is not confirmation. Keep streaming until finish.
    if (!response.ok || response.status === 202) return;
  } catch (err) {
    log.error("Failed to abort chat stream on server", { error: err });
    return;
  }

  // A late acknowledgement must not reset a different turn or stop twice.
  if (refs.pendingRef.current !== pendingTurn || refs.stoppedRef.current)
    return;

  refs.stoppedRef.current = true;
  refs.awaitingApprovalRef.current = false;
  clearInflightState(chatId);

  const partialText = refs.accumulatedTextRef.current;
  const reasoning = refs.accumulatedReasoningRef.current;
  const messageId = refs.assistantMessageIdRef.current || crypto.randomUUID();
  const chat = useAppStore.getState().chats?.[chatId];
  const userMsgId = resolveUserMessageIdForStop(
    pendingTurn.userMessageId,
    chat,
  );

  const completedTools: ToolCallState[] = refs.activeToolCallsRef.current.map(
    (tc) => {
      const isDelegate =
        tc.toolName === "delegate_task" ||
        tc.toolName === INTERNAL_TOOL_IDS.DELEGATE_TASK;
      if (tc.status === "calling" && isDelegate) {
        return {
          ...tc,
          status: "complete",
          result: interruptSubagentResult(tc.result),
        };
      }
      return {
        ...tc,
        status: "complete",
        result:
          tc.result !== undefined
            ? tc.result
            : { error: "Tool execution was interrupted" },
      };
    },
  );
  const hasPartial = Boolean(
    partialText || reasoning || completedTools.length > 0,
  );

  refs.lastChunkTimeRef.current = 0;
  resetStreamingState();

  if (hasPartial && userMsgId) {
    const resolvedModel = resolveModelForStop(pendingTurn.model, chat);
    const stopMetadata = buildAssistantFinishMetadata({
      model: resolvedModel,
      reasoning,
      completedTools,
      finishReason: "stop",
      stopped: true,
      pendingApprovals: [],
    });
    addMessage(chatId, {
      role: "assistant",
      content: partialText,
      parentId: userMsgId,
      id: messageId,
      metadata: stopMetadata,
      reasoning: reasoning || undefined,
    });
    if (!refs.rejoinedRef.current) {
      try {
        const res = await persistMessage(chatId, {
          id: messageId,
          role: "assistant",
          content: partialText,
          parentId: userMsgId,
          metadata: stopMetadata,
        });
        if (res && !res.ok) {
          log.error("Failed to persist stopped message", {
            code: res.error.code,
          });
        }
      } catch (err) {
        log.error("Failed to persist stopped message", { error: err });
      }
    }
  }
}
