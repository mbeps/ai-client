import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { attachment, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { requireAccess } from "@/lib/permissions/require-access";
import type { AuthorizedAttachmentContext } from "@/types/lib/attachments/attachment-auth";

/**
 * Validates session authentication and asserts access to an attachment:
 * allowed for the uploader, or for anyone with `read` access to the chat
 * containing the attachment's message.
 *
 * @param id - Attachment UUID.
 * @returns Object containing acting user ID and the fetched attachment record.
 * @throws {AppException} If unauthenticated, invalid UUID, or no access.
 * @author Maruf Bepary
 */
export async function requireUserAttachment(
  id: string,
): Promise<AuthorizedAttachmentContext> {
  const session = await requireSession();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid UUID format",
    });
  }
  const validatedId = parsed.data;

  const [row] = await db
    .select()
    .from(attachment)
    .where(eq(attachment.id, validatedId));

  if (!row) {
    throw new AppException({
      code: ERROR_CODE.NOT_FOUND,
      message: "Not Found",
    });
  }

  if (row.userId !== session.user.id) {
    if (!row.messageId) {
      throw new AppException({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }
    const [msgRow] = await db
      .select({ chatId: message.chatId })
      .from(message)
      .where(eq(message.id, row.messageId));
    if (!msgRow) {
      throw new AppException({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }
    const accessResult = await requireAccess(
      session.user.id,
      "chat",
      msgRow.chatId,
      "read",
    );
    if (!accessResult.ok) {
      throw new AppException({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }
  }

  return {
    userId: session.user.id,
    attachment: row,
  };
}
