"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { MAX_MESSAGE_METADATA_LENGTH } from "@/schemas/chat/chat";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Updates message metadata after verifying editor or owner access on the chat.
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

    const [row] = await db
      .select({
        messageId: message.id,
        chatId: message.chatId,
      })
      .from(message)
      .where(eq(message.id, messageId));

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      row.chatId,
      "update",
    );
    if (!accessResult.ok) {
      return accessResult;
    }

    await db.update(message).set({ metadata }).where(eq(message.id, messageId));

    return ok(undefined);
  },
);
