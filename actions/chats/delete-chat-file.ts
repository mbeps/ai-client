"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { attachment, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { findOwnedChat } from "@/lib/chat/find-owned-chat";
import { stripDeletedFileRefs } from "@/lib/chat/strip-deleted-file-refs";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "messages"]);

const deleteChatFileSchema = z
  .object({
    chatId: z.uuid(),
    messageId: z.string().min(1).max(128),
    attachmentId: z.uuid().optional(),
    url: z.string().min(1).max(4096).optional(),
  })
  .refine((data) => Boolean(data.attachmentId || data.url), {
    message: "Either attachmentId or url is required",
  });

export type DeleteChatFileInput = z.infer<typeof deleteChatFileSchema>;

export interface DeleteChatFileResult {
  freedBytes: number;
  metadata: string | null;
  content: string | null;
  metadataChanged: boolean;
  contentChanged: boolean;
}

/**
 * Deletes an attachment or external asset reference from a chat message.
 * - For attachments (`attachmentId`), deletes the user-owned DB row first and
 *   sweeps the S3 object only after the reference count drops to zero.
 * - Scrubs matching references from `message.metadata.toolResults` (preserving
 *   AI SDK tool-call symmetry) and `message.content` so agents in the chat can
 *   no longer access the deleted file.
 *
 * @param input - Target chat, message, and attachment ID or asset URL.
 * @returns Updated metadata/content flags and freed storage bytes.
 * @author Maruf Bepary
 */
export const deleteChatFile = defineAction(
  async (
    input: DeleteChatFileInput,
  ): Promise<Result<DeleteChatFileResult, CommonError>> => {
    const session = await requireSession();
    const parsed = deleteChatFileSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid input",
      });
    }

    const { chatId, messageId, attachmentId, url } = parsed.data;
    const ownedChat = await findOwnedChat(chatId, session.user.id);
    if (!ownedChat) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const txResult = await db.transaction(async (tx) => {
      // When deleting by URL, scan all messages in the chat so deduplicated
      // references in other messages do not immediately reappear in the UI.
      const rows = await tx
        .select({
          id: message.id,
          metadata: message.metadata,
          content: message.content,
        })
        .from(message)
        .where(
          url
            ? eq(message.chatId, chatId)
            : and(eq(message.id, messageId), eq(message.chatId, chatId)),
        );

      const targetRow = rows.find((row) => row.id === messageId);
      if (!targetRow) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      const deletedAttachments = attachmentId
        ? await tx
            .delete(attachment)
            .where(
              and(
                eq(attachment.id, attachmentId),
                eq(attachment.messageId, messageId),
                eq(attachment.userId, session.user.id),
              ),
            )
            .returning({
              id: attachment.id,
              key: attachment.key,
              size: attachment.size,
            })
        : [];

      let anyScrubbed = false;
      let targetScrubbed = {
        metadata: targetRow.metadata,
        content: targetRow.content as string | null,
        metadataChanged: false,
        contentChanged: false,
      };

      for (const row of rows) {
        const scrubbed = stripDeletedFileRefs(
          { metadata: row.metadata, content: row.content },
          row.id === messageId ? { attachmentId, url } : { url },
        );
        if (row.id === messageId) {
          targetScrubbed = scrubbed;
        }
        if (scrubbed.metadataChanged || scrubbed.contentChanged) {
          anyScrubbed = true;
          const updateValues: Partial<
            Pick<typeof message.$inferInsert, "metadata" | "content">
          > = {};
          if (scrubbed.metadataChanged) {
            updateValues.metadata = scrubbed.metadata;
          }
          if (scrubbed.contentChanged && scrubbed.content !== null) {
            updateValues.content = scrubbed.content;
          }
          await tx
            .update(message)
            .set(updateValues)
            .where(and(eq(message.id, row.id), eq(message.chatId, chatId)));
        }
      }

      if (deletedAttachments.length === 0 && !anyScrubbed) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }

      return ok({
        keys: deletedAttachments.map((row) => row.key),
        freedBytes: deletedAttachments.reduce(
          (sum, row) => sum + Math.max(0, row.size),
          0,
        ),
        metadata: targetScrubbed.metadata,
        content: targetScrubbed.content,
        metadataChanged: targetScrubbed.metadataChanged,
        contentChanged: targetScrubbed.contentChanged,
      });
    });

    if (!txResult.ok) {
      return txResult;
    }

    if (txResult.value.keys.length > 0) {
      await sweepOrphanedAttachmentKeys(txResult.value.keys);
    }

    log.info(
      "Chat file deleted (chatId: {chatId}, messageId: {messageId}, freedBytes: {bytes})",
      {
        chatId,
        messageId,
        bytes: txResult.value.freedBytes,
      },
    );

    return ok({
      freedBytes: txResult.value.freedBytes,
      metadata: txResult.value.metadata,
      content: txResult.value.content,
      metadataChanged: txResult.value.metadataChanged,
      contentChanged: txResult.value.contentChanged,
    });
  },
  { allowWhenStorageFull: true },
);
