import { DEFAULT_LINKABLE_BUILT_IN_AGENTS } from "@/config/built-in-agents";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { resolveTargetAgent } from "@/lib/subagents/subagent-dispatch-helpers";
import type { Agent } from "@/types/agent/agent";
import type { ConsumeModelStreamResult } from "@/types/chat/chat-response-types";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";
import type { PendingApproval } from "@/types/tool/approval";
import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

/**
 * Formats tool error payload into a reliable error string.
 *
 * @param rawErr - Target raw err
 * @returns The resolved result
 * @author Maruf Bepary
 */
function formatToolErrorMessage(rawErr: unknown): string {
  if (rawErr instanceof Error) {
    return rawErr.message;
  }
  if (typeof rawErr === "string") {
    return rawErr;
  }
  return JSON.stringify(rawErr ?? "Tool execution failed");
}

/** Records the final outcome of a parked tool approval call during stream consumption. */
interface ParkedToolOutcome {
  toolName: string;
  result: unknown;
  serverName?: string;
}

/** Mutable accumulator tracking parts, active blocks, and usage while consuming a model stream. */
interface StreamConsumerState {
  completedTools: CompletedToolRecord[];
  toolSourceMap: Record<string, string>;
  parkedResults: Map<string, ParkedToolOutcome>;
  emit: (data: ChatStreamEvent) => Promise<void>;
  linkedSubagents?: readonly Agent[];
  blockedCallIds: Set<string>;
  pendingApprovals: PendingApproval[];
  approvalContext?: StreamApprovalContext;
}

/** Context required to persist and resolve tool approval requests mid-stream. */
interface StreamApprovalContext {
  toolServerIdMap?: Record<string, string>;
  round: number;
  maxRounds?: number;
}

/** Normalized chunk shape emitted by the AI SDK full stream. */
interface StreamChunk {
  type: string;
  text?: string;
  id?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  error?: unknown;
  approvalId?: string;
  isAutomatic?: boolean;
  reason?: unknown;
  signature?: unknown;
  preliminary?: boolean;
  toolCall?: {
    toolCallId: string;
    toolName: string;
    input?: unknown;
  };
}

/**
 * Records a completed or errored tool outcome on the matching `completedTools` entry,
 * or parks it in `parkedResults` when the outcome chunk arrives before `tool-call` (AI SDK v7 resume).
 */
function recordToolOutcome(
  state: StreamConsumerState,
  toolCallId: string,
  toolName: string,
  result: unknown,
  isPreliminary = false,
): { serverName: string | undefined } {
  const tc = state.completedTools.find((t) => t.toolCallId === toolCallId);
  const serverName = tc?.serverName ?? state.toolSourceMap[toolName];

  if (!isPreliminary) {
    if (tc) {
      tc.result = result;
      delete tc.preliminaryResult;
    } else {
      state.parkedResults.set(toolCallId, {
        toolName,
        result,
        serverName,
      });
    }
  } else if (
    tc &&
    (toolName === "delegate_task" ||
      toolName === INTERNAL_TOOL_IDS.DELEGATE_TASK)
  ) {
    tc.preliminaryResult = result;
  }

  return { serverName };
}

/** Processes a `tool-call` stream chunk, recording it on the active message parts. */
async function handleToolCallChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  const {
    completedTools,
    toolSourceMap,
    emit,
    linkedSubagents,
    parkedResults,
  } = state;
  const toolCallId = chunk.toolCallId ?? "";
  const toolName = chunk.toolName ?? "";
  const serverName = toolSourceMap[toolName];
  let args = chunk.input;
  const isSubagent =
    toolName === "delegate_task" ||
    toolName === INTERNAL_TOOL_IDS.DELEGATE_TASK;
  if (isSubagent && chunk.input && typeof chunk.input === "object") {
    const rawInput = chunk.input as Record<string, unknown>;
    const targetAgent = resolveTargetAgent(
      linkedSubagents ?? DEFAULT_LINKABLE_BUILT_IN_AGENTS,
      typeof rawInput.agent === "string" ? rawInput.agent : undefined,
      typeof rawInput.role === "string" ? rawInput.role : undefined,
    );
    if (targetAgent) {
      args = {
        ...rawInput,
        agentId: targetAgent.id,
        agentName: targetAgent.name,
      };
    }
  }
  const parked = parkedResults.get(toolCallId);
  if (parked) {
    parkedResults.delete(toolCallId);
  }
  const existing = completedTools.find((t) => t.toolCallId === toolCallId);
  if (existing) {
    existing.args = args;
    if (serverName) existing.serverName = serverName;
    if (parked !== undefined) existing.result = parked.result;
  } else {
    completedTools.push({
      toolCallId,
      toolName,
      args,
      serverName,
      ...(parked !== undefined ? { result: parked.result } : {}),
    });
  }
  await emit({
    type: "tool-call",
    toolCallId,
    toolName,
    args,
    serverName,
  });
}

const MAX_SUBAGENT_PART_OUTPUT_CHARS = 4000;

/** Bounds oversized tool output payloads before persisting them to the message parts list. */
function boundToolPartOutput(output: unknown): unknown {
  if (typeof output === "string") {
    return output.length > MAX_SUBAGENT_PART_OUTPUT_CHARS
      ? `${output.slice(0, MAX_SUBAGENT_PART_OUTPUT_CHARS)}\n[... truncated]`
      : output;
  }
  if (output !== null && typeof output === "object") {
    try {
      const serialized = JSON.stringify(output);
      if (serialized.length > MAX_SUBAGENT_PART_OUTPUT_CHARS) {
        return `${serialized.slice(0, MAX_SUBAGENT_PART_OUTPUT_CHARS)}\n[... truncated]`;
      }
    } catch {
      return "[unserializable output]";
    }
  }
  return output;
}

/**
 * Preserves the structured subagent UIMessage (parts + metadata) for UI rendering
 * and PostgreSQL persistence while capping oversized nested tool outputs.
 */
function boundSubagentResultForPersistence(rawResult: unknown): unknown {
  if (rawResult === undefined || rawResult === null) {
    return "Subagent finished with no text output.";
  }
  if (typeof rawResult !== "object") {
    return rawResult;
  }
  const msg = rawResult as Record<string, unknown>;
  if (!Array.isArray(msg.parts)) {
    return rawResult;
  }
  return {
    ...msg,
    parts: msg.parts.map((part) => {
      if (
        part &&
        typeof part === "object" &&
        "output" in part &&
        (part as { output?: unknown }).output !== undefined
      ) {
        return {
          ...part,
          output: boundToolPartOutput((part as { output?: unknown }).output),
        };
      }
      return part;
    }),
  };
}

/** Processes a `tool-result` stream chunk and updates the matching tool invocation part. */
async function handleToolResultChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  const isPreliminary = Boolean(chunk.preliminary);
  const toolCallId = chunk.toolCallId ?? "";
  const toolName = chunk.toolName ?? "";
  const rawResult = chunk.output;
  const isSubagent =
    toolName === "delegate_task" ||
    toolName === INTERNAL_TOOL_IDS.DELEGATE_TASK;
  const finalResult = isSubagent
    ? boundSubagentResultForPersistence(rawResult)
    : rawResult;

  const { serverName } = recordToolOutcome(
    state,
    toolCallId,
    toolName,
    finalResult,
    isPreliminary,
  );

  await state.emit({
    type: "tool-result",
    toolCallId,
    toolName,
    result: isPreliminary ? rawResult : finalResult,
    serverName,
    preliminary: isPreliminary,
  });
}

/** Processes a `tool-error` stream chunk and records the error state on the tool part. */
async function handleToolErrorChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  const toolCallId = chunk.toolCallId ?? "";
  const toolName = chunk.toolName ?? "";
  const errorResult = { error: formatToolErrorMessage(chunk.error) };
  const { serverName } = recordToolOutcome(
    state,
    toolCallId,
    toolName,
    errorResult,
  );
  await state.emit({
    type: "tool-result",
    toolCallId,
    toolName,
    result: errorResult,
    serverName,
  });
}

const DELTA_COALESCE_INTERVAL_MS = 40;

/** Processes a `tool-output-denied` stream chunk when a user denies a tool call. */
async function handleToolOutputDeniedChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  const toolCallId = chunk.toolCallId ?? "";
  const deniedResult = { denied: true, error: "Denied by user" };
  const tc = state.completedTools.find((t) => t.toolCallId === toolCallId);
  const toolName = chunk.toolName ?? tc?.toolName ?? "tool";
  const { serverName } = recordToolOutcome(
    state,
    toolCallId,
    toolName,
    deniedResult,
  );

  await state.emit({
    type: "tool-result",
    toolCallId,
    toolName,
    result: deniedResult,
    serverName,
  });
}

/** Processes a `tool-approval-request` stream chunk and parks the run for user approval. */
async function handleToolApprovalRequestChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  if (chunk.isAutomatic === true) {
    return;
  }

  const toolCallId: string =
    chunk.toolCall?.toolCallId ?? chunk.toolCallId ?? "";
  const toolName: string = chunk.toolCall?.toolName ?? chunk.toolName ?? "";
  const args = chunk.toolCall?.input ?? chunk.input;

  state.blockedCallIds.add(toolCallId);

  const round = state.approvalContext?.round ?? 1;
  const maxRounds = state.approvalContext?.maxRounds ?? 10;
  if (round > maxRounds) {
    await state.emit({
      type: "tool-result",
      toolCallId,
      toolName,
      result: { error: "Maximum tool approval rounds exceeded" },
      serverName: state.toolSourceMap[toolName],
    });
    return;
  }

  const approval: PendingApproval = {
    approvalId: chunk.approvalId ?? "",
    toolCallId,
    toolName,
    serverName: state.toolSourceMap[toolName],
    serverId: state.approvalContext?.toolServerIdMap?.[toolName],
    args,
    reason: typeof chunk.reason === "string" ? chunk.reason : undefined,
    signature: typeof chunk.signature === "string" ? chunk.signature : "",
  };

  state.pendingApprovals.push(approval);
}

/** Dispatches non-text-delta stream chunks (tool events, finish markers, errors) to their handlers. */
async function handleNonDeltaChunk(
  chunk: StreamChunk,
  state: StreamConsumerState,
): Promise<void> {
  if (chunk.type === "tool-call") {
    await handleToolCallChunk(chunk, state);
  } else if (chunk.type === "tool-result") {
    await handleToolResultChunk(chunk, state);
  } else if (chunk.type === "tool-error") {
    await handleToolErrorChunk(chunk, state);
  } else if (chunk.type === "tool-output-denied") {
    await handleToolOutputDeniedChunk(chunk, state);
  } else if (chunk.type === "tool-approval-request") {
    await handleToolApprovalRequestChunk(chunk, state);
  }
}

/**
 * Consumes chunks from a model stream, emits realtime events, and tracks completed tools.
 *
 * @param fullStream - Target full stream
 * @param abortSignal - Target abort signal
 * @param emit - Target emit
 * @param toolSourceMap - Target tool source map
 * @param completedTools - Target completed tools
 * @returns The resolved result
 * @author Maruf Bepary
 */
/**
 * Internal state for delta streaming buffering and rate-limiting.
 */
interface DeltaStreamContext {
  accumulatedText: string;
  accumulatedReasoning: string;
  bufferedText: string;
  bufferedReasoning: string;
  lastTextFlushTime: number;
  lastReasoningFlushTime: number;
  flushReasoning: () => Promise<void>;
  flushText: () => Promise<void>;
  flushDeltas: () => Promise<void>;
}

/**
 * Handles text delta chunks, flushing pending reasoning and coalescing output text.
 *
 * @param chunkText - Text delta chunk from model stream
 * @param ctx - Delta streaming context state
 * @author Maruf Bepary
 */
async function handleStreamTextDelta(
  chunkText: string,
  ctx: DeltaStreamContext,
): Promise<void> {
  ctx.accumulatedText += chunkText;
  if (ctx.bufferedReasoning.length > 0) {
    await ctx.flushReasoning();
  }
  ctx.bufferedText += chunkText;
  if (Date.now() - ctx.lastTextFlushTime >= DELTA_COALESCE_INTERVAL_MS) {
    await ctx.flushText();
  }
}

/**
 * Handles reasoning delta chunks, flushing pending text and coalescing output reasoning.
 *
 * @param chunkText - Reasoning delta chunk from model stream
 * @param ctx - Delta streaming context state
 * @author Maruf Bepary
 */
async function handleStreamReasoningDelta(
  chunkText: string,
  ctx: DeltaStreamContext,
): Promise<void> {
  ctx.accumulatedReasoning += chunkText;
  if (ctx.bufferedText.length > 0) {
    await ctx.flushText();
  }
  ctx.bufferedReasoning += chunkText;
  if (Date.now() - ctx.lastReasoningFlushTime >= DELTA_COALESCE_INTERVAL_MS) {
    await ctx.flushReasoning();
  }
}

/** Finalizes any parked tool approvals that completed during the stream. */
function finalizeCompletedToolApprovals(
  completedTools: CompletedToolRecord[],
  blockedCallIds: Set<string>,
): void {
  for (let i = completedTools.length - 1; i >= 0; i--) {
    if (blockedCallIds.has(completedTools[i]!.toolCallId)) {
      completedTools.splice(i, 1);
    }
  }
}

/**
 * Consumes an AI SDK `fullStream`, emitting throttled text/reasoning deltas and
 * tracking completed tool calls, approval pauses, and abort signals.
 */
export async function consumeModelStream(
  fullStream: AsyncIterable<StreamChunk>,
  abortSignal: AbortSignal,
  emit: (data: ChatStreamEvent) => Promise<void>,
  toolSourceMap: Record<string, string>,
  completedTools: CompletedToolRecord[],
  linkedSubagents?: readonly Agent[],
  approvalContext?: StreamApprovalContext,
): Promise<ConsumeModelStreamResult> {
  const flushReasoning = async (): Promise<void> => {
    if (ctx.bufferedReasoning.length === 0) return;
    const reasoningToEmit = ctx.bufferedReasoning;
    ctx.bufferedReasoning = "";
    ctx.lastReasoningFlushTime = Date.now();
    await emit({ type: "reasoning-delta", reasoning: reasoningToEmit });
  };

  const flushText = async (): Promise<void> => {
    if (ctx.bufferedText.length === 0) return;
    const textToEmit = ctx.bufferedText;
    ctx.bufferedText = "";
    ctx.lastTextFlushTime = Date.now();
    await emit({ type: "text-delta", text: textToEmit });
  };

  const flushDeltas = async (): Promise<void> => {
    await flushReasoning();
    await flushText();
  };

  const ctx: DeltaStreamContext = {
    accumulatedText: "",
    accumulatedReasoning: "",
    bufferedText: "",
    bufferedReasoning: "",
    lastTextFlushTime: 0,
    lastReasoningFlushTime: 0,
    flushReasoning,
    flushText,
    flushDeltas,
  };

  const consumerState: StreamConsumerState = {
    completedTools,
    toolSourceMap,
    parkedResults: new Map<string, ParkedToolOutcome>(),
    emit,
    linkedSubagents,
    blockedCallIds: new Set<string>(),
    pendingApprovals: [],
    approvalContext,
  };

  let streamError: unknown;

  for await (const chunk of fullStream) {
    if (abortSignal.aborted) {
      await ctx.flushDeltas();
      finalizeCompletedToolApprovals(
        completedTools,
        consumerState.blockedCallIds,
      );
      return {
        accumulatedText: ctx.accumulatedText,
        accumulatedReasoning: ctx.accumulatedReasoning,
        aborted: true,
        pendingApprovals: consumerState.pendingApprovals,
      };
    }

    if (chunk.type === "text-delta") {
      await handleStreamTextDelta(chunk.text ?? "", ctx);
    } else if (chunk.type === "reasoning-delta") {
      await handleStreamReasoningDelta(chunk.text ?? "", ctx);
    } else if (chunk.type === "error") {
      // Defer error emission to the caller so cleanup and single-emit handling run once.
      streamError = chunk.error ?? new Error("Model stream error");
      break;
    } else {
      await ctx.flushDeltas();
      await handleNonDeltaChunk(chunk, consumerState);
    }
  }

  await ctx.flushDeltas();
  finalizeCompletedToolApprovals(completedTools, consumerState.blockedCallIds);

  return {
    accumulatedText: ctx.accumulatedText,
    accumulatedReasoning: ctx.accumulatedReasoning,
    aborted: false,
    pendingApprovals: consumerState.pendingApprovals,
    ...(streamError !== undefined ? { streamError } : {}),
  };
}
