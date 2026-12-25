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
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "chats"]);

/**
 * Updates the current leaf pointer for a chat session.
 * Used when navigating between different message branches in the tree.
 *
 * @param chatId - Unique identifier of the chat.
 * @param leafId - Unique identifier of the message that is now the active tip.
 * @returns Result void.
 * @author Maruf Bepary
 */
export const updateCurrentLeaf = defineAction(
  async (
    chatId: string,
    leafId: string,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    const parsedChatId = z.uuid().safeParse(chatId);
    const parsedLeafId = z.uuid().safeParse(leafId);

    if (!parsedChatId.success || !parsedLeafId.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid UUID format",
      });
    }

    const validatedChatId = parsedChatId.data;
    const validatedLeafId = parsedLeafId.data;

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      validatedChatId,
      "update",
    );
    if (!accessResult.ok) {
      return accessResult;
    }

    const [leafRow] = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(
          eq(message.id, validatedLeafId),
          eq(message.chatId, validatedChatId),
        ),
      );

    if (!leafRow) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Message not found",
      });
    }

    await db
      .update(chat)
      .set({ currentLeafId: validatedLeafId, updatedAt: new Date() })
      .where(eq(chat.id, validatedChatId))
      .returning({ id: chat.id });

    log.debug(
      "Updated current chat leaf pointer (chatId: {chatId}, leafId: {leafId})",
      {
        chatId: validatedChatId,
        leafId: validatedLeafId,
      },
    );

    return ok(undefined);
  },
);
