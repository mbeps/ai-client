"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { persistMessageSchema } from "@/schemas/chat/chat";
import type { CommonError } from "@/types/error/common-error";
import type { MessageRow } from "@/types/message/message-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "messages"]);

/**
 * Type representing a tool call or result item with optional server attribution.
 */
type ToolMetaItem = { toolCallId: string; serverName?: string };

/**
 * Type guard verifying an unknown item contains a valid toolCallId string.
 */
function isToolMetaItem(item: unknown): item is ToolMetaItem {
  return Boolean(
    item &&
      typeof item === "object" &&
      "toolCallId" in item &&
      typeof (item as { toolCallId: unknown }).toolCallId === "string",
  );
}

/** Returns whether a tool result object represents an interrupted placeholder. */
function isInterruptedToolResult(
  result: unknown,
): result is Record<string, unknown> {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return false;
  }
  const r = result as Record<string, unknown>;
  return r.interrupted === true || r.error === "Tool execution was interrupted";
}

/** Returns the count of structured parts on a tool result object, or 0. */
function toolResultPartsCount(result: Record<string, unknown>): number {
  return Array.isArray(result.parts) ? result.parts.length : 0;
}

/**
 * Picks the richer terminal result on conflict so an interrupted placeholder
 * never overwrites a completed sibling and partial snapshots are preserved.
 */
function pickRicherToolResult(existing: unknown, incoming: unknown): unknown {
  const existingInterrupted = isInterruptedToolResult(existing);
  const incomingInterrupted = isInterruptedToolResult(incoming);
  if (!existingInterrupted && incomingInterrupted) {
    return existing;
  }
  if (
    existingInterrupted &&
    incomingInterrupted &&
    toolResultPartsCount(existing) > toolResultPartsCount(incoming)
  ) {
    return existing;
  }
  return incoming;
}

/**
 * Merges tool call or tool result arrays by `toolCallId`, unioning existing and incoming
 * items while preserving `serverName` and existing results when missing on incoming items.
 *
 * @param existingItems - Existing tool metadata array from database
 * @param incomingItems - Incoming tool metadata array
 * @returns Merged tool metadata array or undefined if neither is an array
 * @author Maruf Bepary
 */
function mergeToolMetaArrays(
  existingItems: unknown,
  incomingItems: unknown,
): unknown {
  if (!Array.isArray(incomingItems)) {
    return incomingItems === undefined ? existingItems : incomingItems;
  }
  if (!Array.isArray(existingItems)) {
    return incomingItems;
  }

  const existingMap = new Map<string, ToolMetaItem>();
  for (const item of existingItems) {
    if (isToolMetaItem(item)) {
      existingMap.set(item.toolCallId, item);
    }
  }

  const seenIds = new Set<string>();
  const result: unknown[] = [];

  for (const item of incomingItems) {
    if (!isToolMetaItem(item)) {
      result.push(item);
      continue;
    }
    seenIds.add(item.toolCallId);
    const prev = existingMap.get(item.toolCallId);
    if (prev) {
      const mergedResult =
        "result" in prev && "result" in item
          ? {
              result: pickRicherToolResult(
                (prev as { result: unknown }).result,
                (item as { result: unknown }).result,
              ),
            }
          : "result" in prev
            ? { result: (prev as { result: unknown }).result }
            : {};
      result.push({
        ...prev,
        ...item,
        serverName: item.serverName ?? prev.serverName,
        ...mergedResult,
      });
    } else {
      result.push({ ...item });
    }
  }

  for (const item of existingItems) {
    if (isToolMetaItem(item) && !seenIds.has(item.toolCallId)) {
      result.push({ ...item });
    }
  }

  return result;
}

/**
 * Merges incoming metadata with existing message metadata on conflict,
 * preserving existing model ID, longer reasoning, and unioning toolCalls/toolResults.
 *
 * @param existingMetadataRaw - Existing JSON metadata from database
 * @param incomingMetadataRaw - Newly provided JSON metadata
 * @returns Merged JSON metadata string or null
 * @author Maruf Bepary
 */
function mergeConflictMetadata(
  existingMetadataRaw: string | null | undefined,
  incomingMetadataRaw: string | null | undefined,
): string | null {
  if (!existingMetadataRaw) return incomingMetadataRaw ?? null;
  if (!incomingMetadataRaw) return existingMetadataRaw;

  try {
    const existingMeta = JSON.parse(existingMetadataRaw);
    const incomingMeta = JSON.parse(incomingMetadataRaw);

    // Preserve non-empty model if incoming model is empty/falsy
    if (!incomingMeta.model && existingMeta.model) {
      incomingMeta.model = existingMeta.model;
    }

    if (
      typeof existingMeta.reasoning === "string" &&
      existingMeta.reasoning.length >
        (typeof incomingMeta.reasoning === "string"
          ? incomingMeta.reasoning.length
          : 0)
    ) {
      incomingMeta.reasoning = existingMeta.reasoning;
    }

    const mergedCalls = mergeToolMetaArrays(
      existingMeta.toolCalls,
      incomingMeta.toolCalls,
    );
    if (mergedCalls !== undefined) {
      incomingMeta.toolCalls = mergedCalls;
    }

    const mergedResults = mergeToolMetaArrays(
      existingMeta.toolResults,
      incomingMeta.toolResults,
    );
    if (mergedResults !== undefined) {
      incomingMeta.toolResults = mergedResults;
    }

    if (incomingMeta.stopped === true || existingMeta.stopped === true) {
      incomingMeta.stopped = true;
      incomingMeta.pendingApprovals = [];
      if (
        typeof existingMeta.stoppedRunId === "string" &&
        existingMeta.stoppedRunId
      ) {
        incomingMeta.stoppedRunId = existingMeta.stoppedRunId;
      }
    }

    return JSON.stringify(incomingMeta);
  } catch {
    return incomingMetadataRaw;
  }
}

/**
 * Persists a message to the database with ownership check.
 * Validates input using Zod before insertion.
 *
 * @param chatId - The ID of the chat the message belongs to.
 * @param msg - The message data to persist.
 * @returns Result containing the persisted message row.
 * @author Maruf Bepary
 */
export const persistMessage = defineAction(
  async (
    chatId: string,
    msg: z.infer<typeof persistMessageSchema>,
  ): Promise<Result<MessageRow, CommonError>> => {
    const session = await requireSession();

    const parsedChatId = z.uuid().safeParse(chatId);
    const parsedMsg = persistMessageSchema.safeParse(msg);

    if (!parsedChatId.success || !parsedMsg.success) {
      const issues: string[] = [];
      if (!parsedChatId.success) {
        issues.push("Invalid chat ID format");
      }
      if (!parsedMsg.success) {
        issues.push(
          ...parsedMsg.error.issues.map(
            (i) => `${i.path.join(".")}: ${i.message}`,
          ),
        );
      }
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: issues[0],
        issues,
      });
    }

    const validatedChatId = parsedChatId.data;
    const validatedMsg = parsedMsg.data;

    if (validatedMsg.parentId === validatedMsg.id) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Message cannot be its own parent",
      });
    }

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      validatedChatId,
      "use",
    );

    if (!accessResult.ok) {
      return accessResult;
    }

    const txResult = await db.transaction(async (tx) => {
      if (validatedMsg.parentId !== null) {
        const [parentRow] = await tx
          .select({ id: message.id })
          .from(message)
          .where(
            and(
              eq(message.id, validatedMsg.parentId),
              eq(message.chatId, validatedChatId),
            ),
          );

        if (!parentRow) {
          return fail({
            code: ERROR_CODE.INVALID_INPUT,
            message: "Parent message not found in chat",
          });
        }
      }

      const existingRows = await tx
        .select({
          id: message.id,
          content: message.content,
          metadata: message.metadata,
        })
        .from(message)
        .where(
          and(
            eq(message.id, validatedMsg.id),
            eq(message.chatId, validatedChatId),
          ),
        )
        .for("update");

      const existingMessage = Array.isArray(existingRows)
        ? existingRows[0]
        : null;
      const contentToSave =
        existingMessage &&
        typeof existingMessage.content === "string" &&
        existingMessage.content.length > validatedMsg.content.length
          ? existingMessage.content
          : validatedMsg.content;
      const metadataToSave = mergeConflictMetadata(
        existingMessage?.metadata,
        validatedMsg.metadata,
      );

      const [newMessage] = await tx
        .insert(message)
        .values({
          id: validatedMsg.id,
          chatId: validatedChatId,
          role: validatedMsg.role,
          content: contentToSave,
          parentId: validatedMsg.parentId,
          metadata: metadataToSave,
          authorUserId: validatedMsg.role === "user" ? session.user.id : null,
        })
        .onConflictDoUpdate({
          target: message.id,
          set: {
            content: contentToSave,
            metadata: metadataToSave,
            updatedAt: new Date(),
          },
          setWhere: eq(message.chatId, validatedChatId),
        })
        .returning();

      if (!newMessage) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden",
        });
      }

      await tx
        .update(chat)
        .set({ currentLeafId: newMessage.id, updatedAt: new Date() })
        .where(eq(chat.id, validatedChatId));

      return ok(newMessage as MessageRow);
    });

    if (!txResult.ok) {
      return txResult;
    }

    const newMessage = txResult.value;

    log.info("Message persisted (id: {id}, chatId: {chatId}, role: {role})", {
      id: newMessage.id,
      chatId: validatedChatId,
      role: newMessage.role,
    });

    return ok(newMessage);
  },
);
