"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import {
  cloneChatWithMessages,
  formatDerivedChatTitle,
} from "@/lib/chat/clone-chat-messages";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { forkChatSchema } from "@/schemas/chat/chat";
import type { ChatRow } from "@/types/chat/chat-row";
import type { CommonError } from "@/types/error/common-error";
import type { MessageRow } from "@/types/message/message-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "fork-chat"]);

/**
 * Walks parent pointers from the target message back to the root and returns
 * the ancestor chain in chronological (root-to-target) order.
 * Returns null when the target message does not exist in `allMessages`.
 */
function collectAncestorChain(
  allMessages: MessageRow[],
  targetMessageId: string,
): MessageRow[] | null {
  const byId = new Map<string, MessageRow>();
  for (const row of allMessages) {
    byId.set(row.id, row);
  }

  const target = byId.get(targetMessageId);
  if (!target) return null;

  const chain: MessageRow[] = [];
  const visited = new Set<string>();
  let current: MessageRow | undefined = target;

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }

  return chain.reverse();
}

/**
 * Forks a chat from a specific persisted message, copying the exact ancestor
 * chain up to that message and linking both chats into a shared fork group.
 * Non-owners fork into their own independent chat without mutating the source chat.
 */
export const forkChat = defineAction(
  async (input: {
    chatId: string;
    messageId: string;
    title?: string;
  }): Promise<Result<ChatRow, CommonError>> => {
    const session = await requireSession();

    const parsed = forkChatSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid input",
      });
    }

    const { chatId, messageId, title } = parsed.data;

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      chatId,
      "read",
    );
    if (!accessResult.ok) {
      return accessResult;
    }
    const isOwner = accessResult.value.role === "owner";

    return db.transaction(async (tx) => {
      const [sourceChat] = await tx
        .select()
        .from(chat)
        .where(eq(chat.id, chatId))
        .for("share");

      if (!sourceChat) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      if (sourceChat.workflowId !== null) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "Workflow chats cannot be forked",
        });
      }

      const allMessages = await tx
        .select()
        .from(message)
        .where(eq(message.chatId, chatId));

      const ancestorChain = collectAncestorChain(allMessages, messageId);
      if (!ancestorChain) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Message Not Found",
        });
      }

      const forkGroupId = isOwner
        ? (sourceChat.forkGroupId ?? crypto.randomUUID())
        : null;
      if (isOwner && !sourceChat.forkGroupId && forkGroupId) {
        await tx
          .update(chat)
          .set({ forkGroupId })
          .where(eq(chat.id, sourceChat.id));
      }

      const newChat = await cloneChatWithMessages({
        tx,
        userId: session.user.id,
        sourceChat,
        sourceMessages: ancestorChain,
        currentLeafSourceId: messageId,
        title: title ?? formatDerivedChatTitle(sourceChat.title, " (Fork)"),
        forkedFromChatId: sourceChat.id,
        forkedFromMessageId: messageId,
        forkGroupId,
      });

      log.info("Forked chat", {
        sourceChatId: sourceChat.id,
        forkedChatId: newChat.id,
        messageId,
        forkGroupId,
      });

      return ok(newChat);
    });
  },
);
