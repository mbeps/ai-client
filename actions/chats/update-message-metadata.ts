"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { MAX_MESSAGE_METADATA_LENGTH } from "@/schemas/chat/chat";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Updates message metadata after validating user ownership of chat.
 *
 * @param messageId - Message identifier to update
 * @param metadata - New metadata JSON string or null
 * @returns Result void.
 * @author Maruf Bepary
 */
export const updateMessageMetadata = defineAction(
  async (
    messageId: string,
    metadata: string | null,
  ): Promise<Result<void, CommonError>> => {
    const session = await requireSession();

    if (
      typeof messageId !== "string" ||
      messageId.length === 0 ||
      messageId.length > 128
    ) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid message ID",
      });
    }
    if (
      metadata !== null &&
      (typeof metadata !== "string" ||
        metadata.length > MAX_MESSAGE_METADATA_LENGTH)
    ) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Metadata exceeds maximum allowed size",
      });
    }

    // Ensure the message belongs to a chat owned by the user
    const [row] = await db
      .select({
        messageId: message.id,
      })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(and(eq(message.id, messageId), eq(chat.userId, session.user.id)));

    if (!row) {
      return fail({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      });
    }

    await db.update(message).set({ metadata }).where(eq(message.id, messageId));

    return ok(undefined);
  },
);
