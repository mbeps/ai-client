import type { ToolSet } from "ai";
import { chatApprovalRegistry } from "@/lib/chat/chat-approval-registry";
import type { ChatStreamEvent } from "@/lib/inngest/chat-channel";
import type { PendingApproval, ToolApprovalMap } from "@/types/tool/approval";

interface QueuedSubagentApproval {
  approval: PendingApproval;
  runOriginal: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

const activeAssistantApprovalLocks = new Map<string, Promise<void>>();

function resolveAbortReason(abortSignal: AbortSignal): Error {
  return abortSignal.reason instanceof Error
    ? abortSignal.reason
    : new Error("Approval wait aborted");
}

/**
 * Serializes approval persistence + emission + waiting per `assistantMessageId`
 * so concurrent subagent `delegate_task` calls never overwrite each other's
 * stored `pendingApprovals` or supersede another subagent's prompt.
 */
async function runWithAssistantApprovalLock<T>(
  assistantMessageId: string,
  abortSignal: AbortSignal,
  fn: () => Promise<T>,
): Promise<T> {
  const prev =
    activeAssistantApprovalLocks.get(assistantMessageId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  activeAssistantApprovalLocks.set(assistantMessageId, chained);

  try {
    await prev;
    if (abortSignal.aborted) {
      throw resolveAbortReason(abortSignal);
    }
    return await fn();
  } finally {
    release();
    if (activeAssistantApprovalLocks.get(assistantMessageId) === chained) {
      activeAssistantApprovalLocks.delete(assistantMessageId);
    }
  }
}

/**
 * Parameters for wrapping a subagent's toolset with sequential human-in-the-loop
 * approval gating.
 */
export interface WrapSubagentToolsWithApprovalParams {
  workerTools: ToolSet;
  toolApprovalMap: ToolApprovalMap;
  subagentId: string;
  subagentName: string;
  toolSourceMap: Record<string, string>;
  toolServerIdMap: Record<string, string>;
  assistantMessageId: string;
  chatId: string;
  abortSignal: AbortSignal;
  emit: (data: ChatStreamEvent) => Promise<void>;
  persistPendingApprovals: (
    approvals: PendingApproval[],
    round: number,
  ) => Promise<void>;
  getNextRound: () => number;
  maxRounds: number;
  refreshApprovalMap?: () => Promise<ToolApprovalMap>;
}

/**
 * Wraps any subagent tool marked `"user-approval"` in `toolApprovalMap` with a
 * microtask-coalesced approval gate.
 *
 * Multiple gated tools invoked in the same `ToolLoopAgent` step are batched in
 * emission order, persisted to PostgreSQL, broadcast via `tool-approval-required`,
 * and awaited via `chatApprovalRegistry`. Approved tools execute sequentially
 * in emission order; denied tools return `{ error: "Denied by user" }` without
 * invoking the underlying `execute` handler.
 */
export function wrapSubagentToolsWithApproval(
  params: WrapSubagentToolsWithApprovalParams,
): ToolSet {
  const {
    workerTools,
    toolApprovalMap,
    subagentId,
    subagentName,
    toolSourceMap,
    toolServerIdMap,
    assistantMessageId,
    abortSignal,
    emit,
    persistPendingApprovals,
    getNextRound,
    maxRounds,
    refreshApprovalMap,
  } = params;

  let currentApprovalMap = toolApprovalMap;
  let pendingBatch: QueuedSubagentApproval[] = [];
  let flushScheduled = false;

  const flushBatch = async (): Promise<void> => {
    flushScheduled = false;
    const batch = pendingBatch;
    pendingBatch = [];

    const approvals = batch.map((entry) => entry.approval);

    let decisions: Map<string, boolean> | null;
    try {
      decisions = await runWithAssistantApprovalLock(
        assistantMessageId,
        abortSignal,
        async () => {
          const round = getNextRound();
          if (round > maxRounds) {
            return null;
          }

          const approvalIds = approvals.map((a) => a.approvalId);
          const decisionPromise = chatApprovalRegistry.waitForDecisions(
            assistantMessageId,
            approvalIds,
            abortSignal,
          );
          decisionPromise.catch(() => {});

          try {
            await persistPendingApprovals(approvals, round);
            await emit({
              type: "tool-approval-required",
              approvals,
              round,
            });
          } catch (error) {
            chatApprovalRegistry.cancelBatch(assistantMessageId, approvalIds);
            throw error;
          }

          return await decisionPromise;
        },
      );
    } catch (error) {
      for (const entry of batch) {
        entry.reject(error);
      }
      return;
    }

    if (decisions === null) {
      for (const entry of batch) {
        entry.resolve({ error: "Maximum tool approval rounds exceeded" });
      }
      return;
    }

    if (
      refreshApprovalMap &&
      Array.from(decisions.values()).some((approved) => approved === true)
    ) {
      try {
        currentApprovalMap = await refreshApprovalMap();
      } catch {
        // Keep currentApprovalMap if refresh fails transiently
      }
    }

    for (const entry of batch) {
      if (abortSignal.aborted) {
        entry.reject(resolveAbortReason(abortSignal));
        continue;
      }

      if (decisions.get(entry.approval.approvalId) !== true) {
        entry.resolve({ error: "Denied by user" });
        continue;
      }

      try {
        const result = await entry.runOriginal();
        entry.resolve(result);
      } catch (error) {
        entry.reject(error);
      }
    }
  };

  const wrapped: ToolSet = {};

  for (const [toolName, toolDef] of Object.entries(workerTools)) {
    if (toolApprovalMap[toolName] !== "user-approval") {
      wrapped[toolName] = toolDef;
      continue;
    }

    const originalExecute = toolDef?.execute;
    const wrappedExecute: NonNullable<ToolSet[string]["execute"]> = async (
      args,
      execOptions,
    ) => {
      const runOriginal = async () => {
        if (typeof originalExecute !== "function") {
          return { error: "Tool has no execute handler" };
        }
        return originalExecute(args, execOptions);
      };

      if (currentApprovalMap[toolName] !== "user-approval") {
        return runOriginal();
      }

      const toolCallId =
        typeof execOptions?.toolCallId === "string" && execOptions.toolCallId
          ? execOptions.toolCallId
          : crypto.randomUUID();

      const approval: PendingApproval = {
        approvalId: crypto.randomUUID(),
        toolCallId,
        toolName,
        serverName: toolSourceMap[toolName],
        serverId: toolServerIdMap[toolName],
        subagentId,
        subagentName,
        args,
        signature: "",
      };

      return new Promise((resolve, reject) => {
        pendingBatch.push({
          approval,
          runOriginal,
          resolve,
          reject,
        });

        if (!flushScheduled) {
          flushScheduled = true;
          queueMicrotask(() => {
            void flushBatch();
          });
        }
      });
    };

    wrapped[toolName] = {
      ...toolDef,
      execute: wrappedExecute,
    };
  }

  return wrapped;
}
