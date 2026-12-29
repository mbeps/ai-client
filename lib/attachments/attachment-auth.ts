import { eq } from "drizzle-orm";
import { ZodError, z } from "zod";
import { db } from "@/drizzle/db";
import { attachment, message } from "@/drizzle/schemas/chat-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { AuthorizedAttachmentContext } from "@/types/lib/attachments/attachment-auth";

/** Authorizes the uploader or a reader of the containing chat without revealing denied rows. */
export async function requireUserAttachment(userId: string, id: string) {
  let validatedId: string;
  try {
    validatedId = z.uuid().parse(id);
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid UUID format",
    });
  }

  const hidden = fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
  try {
    const [row] = await db
      .select()
      .from(attachment)
      .where(eq(attachment.id, validatedId));
    if (!row) return hidden;

    if (row.userId !== userId) {
      if (!row.messageId) return hidden;
      const [msgRow] = await db
        .select({ chatId: message.chatId })
        .from(message)
        .where(eq(message.id, row.messageId));
      if (!msgRow) return hidden;
      const access = await requireAccess(userId, "chat", msgRow.chatId, "read");
      if (!access.ok) return hidden;
    }
    return ok<AuthorizedAttachmentContext>({ userId, attachment: row });
  } catch {
    return fail(maskInternalError("authorize attachment"));
  }
}
