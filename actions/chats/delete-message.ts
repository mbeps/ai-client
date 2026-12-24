"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import { requireSession } from "@/lib/auth/require-session";
import { abortChatStream } from "@/lib/chat/abort-chat-stream";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { findOwnedChat } from "@/lib/chat/find-owned-chat";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "messages"]);

/**
 * Recursively deletes a message and all its children/descendants from the tree.
 * Bulk deletes the collected IDs and updates the chat's current leaf tip.
 *
 * @param chatId - The ID of the chat containing the message.
 * @param messageId - The ID of the message to delete.
 * @param newLeafId - The new leaf node ID to set as current for the chat.
 * @returns Result void.
 */
export const deleteMessage = defineAction(
  async (
    chatId: string,
    messageId: string,
    newLeafId: string | null,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    const parsedChatId = z.uuid().safeParse(chatId);
    const parsedMessageId = z.uuid().safeParse(messageId);
    const parsedNewLeafId = z.uuid().nullable().safeParse(newLeafId);

    if (
      !parsedChatId.success ||
      !parsedMessageId.success ||
      !parsedNewLeafId.success
    ) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid UUID format",
      });
    }

    const validatedChatId = parsedChatId.data;
    const validatedMessageId = parsedMessageId.data;
    const validatedNewLeafId = parsedNewLeafId.data;

    // Verify chat ownership
    const chatRow = await findOwnedChat(validatedChatId, session.user.id);
    if (!chatRow) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    if (chatAbortRegistry.has(validatedChatId)) {
      log.info(
        "Aborting active stream due to message deletion (chatId: {chatId}, messageId: {messageId})",
        {
          chatId: validatedChatId,
          messageId: validatedMessageId,
        },
      );
      await abortChatStream(validatedChatId, session.user.id);
    }

    const txResult = await db.transaction(async (tx) => {
      // Fetch all message stubs (id + parentId) for the chat to build the subtree
      const allMessages = await tx
        .select({ id: message.id, parentId: message.parentId })
        .from(message)
        .where(eq(message.chatId, validatedChatId));

      if (!allMessages.some((m) => m.id === validatedMessageId)) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      // Build a children map: parentId → childIds[]
      const childrenMap = new Map<string, string[]>();
      for (const m of allMessages) {
        if (m.parentId) {
          const existing = childrenMap.get(m.parentId) ?? [];
          existing.push(m.id);
          childrenMap.set(m.parentId, existing);
        }
      }

      // Collect the target message and ALL its descendants (depth-first) with cycle guard
      const toDelete: string[] = [];
      const seen = new Set<string>();
      const collect = (id: string) => {
        if (seen.has(id)) return;
        seen.add(id);
        toDelete.push(id);
        for (const childId of childrenMap.get(id) ?? []) {
          collect(childId);
        }
      };
      collect(validatedMessageId);

      const remainingIds = new Set(
        allMessages.filter((m) => !seen.has(m.id)).map((m) => m.id),
      );
      if (
        validatedNewLeafId !== null &&
        !remainingIds.has(validatedNewLeafId)
      ) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "Invalid new leaf ID",
        });
      }

      const keys = await tx
        .selectDistinct({ key: attachment.key })
        .from(attachment)
        .where(inArray(attachment.messageId, toDelete));

      await tx
        .delete(subagentScratchpad)
        .where(
          and(
            eq(subagentScratchpad.chatId, validatedChatId),
            inArray(subagentScratchpad.messageId, toDelete),
          ),
        );
      await tx
        .delete(message)
        .where(
          and(
            eq(message.chatId, validatedChatId),
            inArray(message.id, toDelete),
          ),
        );
      await tx
        .update(chat)
        .set({ currentLeafId: validatedNewLeafId, updatedAt: new Date() })
        .where(
          and(eq(chat.id, validatedChatId), eq(chat.userId, session.user.id)),
        );

      return ok({
        keys: keys.map((k) => k.key),
        deletedCount: toDelete.length,
      });
    });

    if (!txResult.ok) {
      return txResult;
    }

    await sweepOrphanedAttachmentKeys(txResult.value.keys);

    log.info(
      "Message and descendants deleted (deletedCount: {count}, messageId: {messageId}, chatId: {chatId})",
      {
        count: txResult.value.deletedCount,
        messageId: validatedMessageId,
        chatId: validatedChatId,
      },
    );

    return ok(undefined);
  },
  { allowWhenStorageFull: true },
);
