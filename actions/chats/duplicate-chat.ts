"use server";

import { asc, eq } from "drizzle-orm";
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
import { duplicateChatSchema } from "@/schemas/chat/chat";
import type { ChatRow } from "@/types/chat/chat-row";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "duplicate-chat"]);

/**
 * Duplicates an entire chat (full branching message tree) into an independent,
 * unlinked copy owned by the acting user with no fork lineage.
 */
export const duplicateChat = defineAction(
  async (input: {
    chatId: string;
    title?: string;
  }): Promise<Result<ChatRow, CommonError>> => {
    const session = await requireSession();

    const parsed = duplicateChatSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid input",
      });
    }

    const { chatId, title } = parsed.data;

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      chatId,
      "read",
    );
    if (!accessResult.ok) {
      return accessResult;
    }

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
          message: "Workflow chats cannot be duplicated",
        });
      }

      const sourceMessages = await tx
        .select()
        .from(message)
        .where(eq(message.chatId, chatId))
        .orderBy(asc(message.createdAt));

      const messageIdSet = new Set(sourceMessages.map((m) => m.id));
      const lastMessageId =
        sourceMessages.length > 0
          ? sourceMessages[sourceMessages.length - 1].id
          : null;
      const currentLeafSourceId =
        sourceChat.currentLeafId && messageIdSet.has(sourceChat.currentLeafId)
          ? sourceChat.currentLeafId
          : lastMessageId;

      const newChat = await cloneChatWithMessages({
        tx,
        userId: session.user.id,
        sourceChat,
        sourceMessages,
        currentLeafSourceId,
        title: title ?? formatDerivedChatTitle(sourceChat.title, " (Copy)"),
        forkedFromChatId: null,
        forkedFromMessageId: null,
        forkGroupId: null,
      });

      log.info("Duplicated chat", {
        sourceChatId: sourceChat.id,
        duplicatedChatId: newChat.id,
      });

      return ok(newChat);
    });
  },
);
