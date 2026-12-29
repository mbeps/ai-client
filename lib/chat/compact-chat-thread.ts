import { generateText } from "ai";
import { and, eq } from "drizzle-orm";
import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";
import { PROMPTS } from "@/config/prompts";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import type { buildResolvedProvider } from "@/lib/chat/build-resolved-provider";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { sliceThreadFromLatestCompaction } from "@/lib/chat/slice-thread-from-compaction";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { ThreadMessage } from "@/types/lib/chat/load-thread-from-db";

/**
 * Resolved provider configuration returned by `buildResolvedProvider`.
 */
type ResolvedProvider = ReturnType<typeof buildResolvedProvider>;

const MAX_TOOL_OUTPUT_CHARS = 1500;
const TRANSCRIPT_CONTEXT_RATIO = 0.7;

/**
 * Formats a single thread message into a bounded, human-readable transcript block
 * for compaction summarization, stripping binary/base64 attachment payloads.
 *
 * @param msg - Thread message to format
 * @returns Formatted transcript string
 * @author Maruf Bepary
 */
function formatMessageForTranscript(msg: ThreadMessage): string {
  const roleLabel = msg.role.toUpperCase();
  const parts: string[] = [];

  if (msg.content.trim()) {
    parts.push(msg.content.trim());
  }

  if (msg.attachments && msg.attachments.length > 0) {
    const names = msg.attachments
      .map((a) => `[Attachment: ${a.name || a.type}]`)
      .join(" ");
    parts.push(names);
  }

  const meta = parseMessageMetadata(msg.metadata);
  if (meta.toolData?.toolCalls && meta.toolData.toolCalls.length > 0) {
    const toolSummary = meta.toolData.toolCalls
      .map((tc) => {
        const result = meta.toolData?.toolResults.find(
          (tr) => tr.toolCallId === tc.toolCallId,
        );
        const resultStr = result
          ? JSON.stringify(result.result ?? "").slice(0, MAX_TOOL_OUTPUT_CHARS)
          : "";
        return `[Tool ${tc.toolName}${resultStr ? `: ${resultStr}` : ""}]`;
      })
      .join("\n");
    parts.push(toolSummary);
  }

  return `${roleLabel}:\n${parts.join("\n")}`;
}

/**
 * Splits formatted messages into chronological transcript chunks bounded by
 * the model's summarization token budget so every turn is summarized.
 *
 * @param messages - Messages to compact
 * @param maxTokens - Maximum token budget per transcript chunk
 * @returns Non-empty array of bounded transcript strings
 * @author Maruf Bepary
 */
function buildTranscriptChunks(
  messages: ThreadMessage[],
  maxTokens: number,
): string[] {
  const formatted = messages.map(formatMessageForTranscript);
  const chunks: string[] = [];
  let currentChunk: string[] = [];
  let currentTokens = 0;

  for (const entry of formatted) {
    const tokens = estimateTokens(entry);
    if (currentChunk.length > 0 && currentTokens + tokens > maxTokens) {
      chunks.push(currentChunk.join("\n\n---\n\n"));
      currentChunk = [entry];
      currentTokens = tokens;
    } else {
      currentChunk.push(entry);
      currentTokens += tokens;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join("\n\n---\n\n"));
  }

  return chunks;
}

const leafChanged = Symbol("compaction leaf changed");

/**
 * Summarizes older conversation turns into a persisted `role: "system"`
 * compaction checkpoint node in the message tree.
 *
 * @param params - Compaction parameters
 * @returns Inserted checkpoint message row and token/count metrics
 * @author Maruf Bepary
 */
export async function compactChatThread(params: {
  chatId: string;
  thread: ThreadMessage[];
  resolved: ResolvedProvider;
  auto?: boolean;
  reparentUserMessageId?: string;
  expectedLeafId?: string;
  minMessagesToCompact?: number;
  abortSignal?: AbortSignal;
}) {
  const {
    chatId,
    thread,
    resolved,
    auto = false,
    reparentUserMessageId,
    expectedLeafId,
    minMessagesToCompact = 2,
    abortSignal,
  } = params;

  const { compactionSummary: previousSummary, activeMessages } =
    sliceThreadFromLatestCompaction(thread);

  const trailingMsg = reparentUserMessageId
    ? (activeMessages.find((m) => m.id === reparentUserMessageId) ??
      activeMessages.at(-1))
    : undefined;

  const messagesToCompact = reparentUserMessageId
    ? activeMessages.filter((m) => m.id !== reparentUserMessageId)
    : activeMessages;

  if (messagesToCompact.length < minMessagesToCompact) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Not Enough Messages To Compact",
    });
  }

  const parentId = reparentUserMessageId
    ? (trailingMsg?.parentId ?? messagesToCompact.at(-1)?.id ?? null)
    : (messagesToCompact.at(-1)?.id ?? null);

  const contextWindow = resolved.modelRow?.contextWindow || 128_000;
  const maxTranscriptTokens = Math.floor(
    contextWindow * TRANSCRIPT_CONTEXT_RATIO,
  );
  const chunks = buildTranscriptChunks(messagesToCompact, maxTranscriptTokens);
  const originalTokens =
    chunks.reduce((sum, chunk) => sum + estimateTokens(chunk), 0) +
    (previousSummary ? estimateTokens(previousSummary) : 0);

  let summary = "";
  let runningSummary = previousSummary;
  for (const chunkTranscript of chunks) {
    if (abortSignal?.aborted) {
      throw abortSignal.reason ?? new DOMException("Aborted", "AbortError");
    }
    let text: string;
    try {
      ({ text } = await generateText({
        model: resolved.sdkProvider.chat(resolved.modelId),
        instructions: PROMPTS.COMPACTION.SYSTEM,
        prompt: PROMPTS.COMPACTION.PROMPT(chunkTranscript, runningSummary),
        timeout: EXECUTION_TIMEOUTS.LLM_CLASSIFIER,
        abortSignal,
      }));
    } catch {
      // Cancellation must not turn into a fallback generation.
      abortSignal?.throwIfAborted();
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "Failed to generate compaction summary",
      });
    }

    const trimmed = text.trim();
    if (!trimmed) {
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: "Failed to generate compaction summary",
      });
    }
    summary = trimmed;
    runningSummary = trimmed;
  }

  const compactedTokens = estimateTokens(summary);
  const checkpointId = crypto.randomUUID();
  const metadata = JSON.stringify({
    compaction: {
      compactedCount: messagesToCompact.length,
      originalTokens,
      compactedTokens,
      model: resolved.modelId,
      auto,
    },
  });

  try {
    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(message)
        .values({
          id: checkpointId,
          chatId,
          parentId,
          role: "system",
          content: summary,
          metadata,
        })
        .returning();

      if (reparentUserMessageId) {
        await tx
          .update(message)
          .set({ parentId: checkpointId })
          .where(
            and(
              eq(message.id, reparentUserMessageId),
              eq(message.chatId, chatId),
            ),
          );
      } else {
        const leafWhere = expectedLeafId
          ? and(eq(chat.id, chatId), eq(chat.currentLeafId, expectedLeafId))
          : eq(chat.id, chatId);
        const updated = await tx
          .update(chat)
          .set({ currentLeafId: checkpointId, updatedAt: new Date() })
          .where(leafWhere)
          .returning({ id: chat.id });

        if (updated.length === 0) {
          // The checkpoint insert must roll back if the active leaf changed.
          throw leafChanged;
        }
      }

      return row;
    });

    return ok({
      message: inserted,
      compactedCount: messagesToCompact.length,
      originalTokens,
      compactedTokens,
      summary,
    });
  } catch (error) {
    if (error === leafChanged) {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "Chat thread changed during compaction. Please retry.",
      });
    }
    return fail(maskInternalError("persist chat compaction"));
  }
}
