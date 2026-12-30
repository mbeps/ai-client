import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { interruptSubagentResult } from "@/lib/chat/interrupt-subagent-result";
import type { PendingApproval } from "@/types/tool/approval";
import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

/**
 * Constructs the metadata JSON string for a finished or parked assistant message.
 * Derives both toolCalls and toolResults directly from completedTools in a single pass.
 *
 * @param params - Generation metadata including model, reasoning, tools, usage, and timing
 * @returns Serialized JSON string suitable for message metadata
 * @author Maruf Bepary
 */
export function buildAssistantFinishMetadata({
  model,
  reasoning,
  completedTools,
  usage,
  finishReason,
  durationMs,
  stopped,
  stoppedRunId,
  pendingApprovals,
  approvalRound,
  parentUserMessageId,
  uiSnapshots,
}: {
  model: string;
  reasoning: string;
  completedTools: CompletedToolRecord[];
  usage?: unknown;
  finishReason?: string;
  durationMs?: number;
  stopped?: boolean;
  stoppedRunId?: string;
  pendingApprovals?: PendingApproval[];
  approvalRound?: number;
  parentUserMessageId?: string;
  uiSnapshots?: Record<string, string>;
}): string {
  const hasPendingApprovals =
    Array.isArray(pendingApprovals) && pendingApprovals.length > 0;

  return JSON.stringify({
    model,
    reasoning,
    toolCalls: completedTools.map((tc) => ({
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      args: tc.args,
      ...(tc.serverName ? { serverName: tc.serverName } : {}),
    })),
    toolResults: hasPendingApprovals
      ? completedTools
          .filter((tc) => tc.result !== undefined)
          .map((tc) => ({
            toolCallId: tc.toolCallId,
            toolName: tc.toolName,
            result: tc.result,
            ...(tc.serverName ? { serverName: tc.serverName } : {}),
          }))
      : completedTools.map((tc) => {
          const isDelegate =
            tc.toolName === "delegate_task" ||
            tc.toolName === INTERNAL_TOOL_IDS.DELEGATE_TASK;
          const result =
            tc.result !== undefined
              ? tc.result
              : stopped && isDelegate
                ? interruptSubagentResult(tc.preliminaryResult)
                : { error: "Tool execution was interrupted" };
          return {
            toolCallId: tc.toolCallId,
            toolName: tc.toolName,
            result,
            ...(tc.serverName ? { serverName: tc.serverName } : {}),
          };
        }),
    usage,
    finishReason,
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(stopped !== undefined ? { stopped } : {}),
    ...(stoppedRunId !== undefined ? { stoppedRunId } : {}),
    ...(pendingApprovals !== undefined ? { pendingApprovals } : {}),
    ...(approvalRound !== undefined ? { approvalRound } : {}),
    ...(parentUserMessageId !== undefined ? { parentUserMessageId } : {}),
    ...(uiSnapshots && Object.keys(uiSnapshots).length > 0
      ? { uiSnapshots }
      : {}),
  });
}
