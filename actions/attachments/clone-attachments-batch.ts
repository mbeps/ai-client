"use server";

import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_IMAGES_PER_MESSAGE,
} from "@/config/attachments";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CloneAttachmentResult } from "@/types/actions/attachments/clone-attachments-batch";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "attachments"]);

/**
 * Creates new attachment records pointing to the same S3 objects in batch.
 *
 * Avoids re-uploading files already in S3 during branching or regeneration.
 * New UUIDs are generated for the clones; S3 keys are reused.
 *
 * Ownership is verified for all source attachments and the target chat.
 *
 * @param sourceAttachmentIds - IDs of attachments to clone.
 * @param targetMessageId - ID of the message to associate clones with.
 * @returns Result wrapping array of cloned attachment details.
 */
export const cloneAttachmentsBatch = defineAction(
  async (
    sourceAttachmentIds: string[],
    targetMessageId: string,
  ): Promise<Result<CloneAttachmentResult[], CommonError>> => {
    if (sourceAttachmentIds.length === 0) return ok([]);

    const parsedIds = z
      .array(z.string().min(1).max(128))
      .max(20)
      .safeParse(sourceAttachmentIds);
    const parsedTarget = z.string().min(1).max(128).safeParse(targetMessageId);
    if (!parsedIds.success || !parsedTarget.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid attachment or message ID",
      });
    }

    const uniqueSourceIds = [...new Set(parsedIds.data)];
    if (uniqueSourceIds.length > MAX_ATTACHMENTS_PER_MESSAGE) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} attachments allowed per message`,
      });
    }

    const session = await requireSession();
    const userId = session.user.id;

    return db.transaction(async (tx) => {
      // 1. Verify source attachments exist and are owned by user or readable via their chat (locked FOR SHARE)
      const sources = await tx
        .select({
          id: attachment.id,
          key: attachment.key,
          name: attachment.name,
          mimeType: attachment.mimeType,
          size: attachment.size,
          extractedText: attachment.extractedText,
          ownerId: attachment.userId,
          chatId: message.chatId,
        })
        .from(attachment)
        .leftJoin(message, eq(attachment.messageId, message.id))
        .where(inArray(attachment.id, uniqueSourceIds))
        .orderBy(asc(attachment.id))
        .for("share");

      if (sources.length !== uniqueSourceIds.length) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "One or more source attachments not found",
        });
      }

      const checkedSourceChats = new Map<string, boolean>();
      for (const source of sources) {
        if (source.ownerId === userId) continue;
        if (!source.chatId) {
          return fail({
            code: ERROR_CODE.FORBIDDEN,
            message: "Forbidden",
          });
        }
        let canRead = checkedSourceChats.get(source.chatId);
        if (canRead === undefined) {
          const readAccess = await requireAccess(
            userId,
            "chat",
            source.chatId,
            "read",
          );
          canRead = readAccess.ok;
          checkedSourceChats.set(source.chatId, canRead);
        }
        if (!canRead) {
          return fail({
            code: ERROR_CODE.FORBIDDEN,
            message: "Forbidden",
          });
        }
      }

      // 2. Verify target message exists and user holds "use" access on its chat (locked FOR UPDATE)
      const [target] = await tx
        .select({ chatId: message.chatId })
        .from(message)
        .innerJoin(chat, eq(message.chatId, chat.id))
        .where(eq(message.id, parsedTarget.data))
        .for("update");

      if (!target) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Target message not found",
        });
      }
      const targetAccess = await requireAccess(
        userId,
        "chat",
        target.chatId,
        "use",
      );
      if (!targetAccess.ok) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden",
        });
      }

      // 2b. Enforce per-message attachment and image quotas
      const existingAttachments = await tx
        .select({ mimeType: attachment.mimeType })
        .from(attachment)
        .where(eq(attachment.messageId, parsedTarget.data));

      if (
        existingAttachments.length + sources.length >
        MAX_ATTACHMENTS_PER_MESSAGE
      ) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} attachments allowed per message`,
        });
      }

      const existingImages = existingAttachments.filter((a) =>
        a.mimeType?.startsWith("image/"),
      ).length;
      const incomingImages = sources.filter((s) =>
        s.mimeType?.startsWith("image/"),
      ).length;
      if (existingImages + incomingImages > MAX_IMAGES_PER_MESSAGE) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: `Maximum ${MAX_IMAGES_PER_MESSAGE} images allowed per message`,
        });
      }

      // 3. Insert clones in batch
      const values = sources.map((source) => ({
        id: crypto.randomUUID(),
        messageId: parsedTarget.data,
        userId,
        name: source.name,
        mimeType: source.mimeType,
        size: source.size,
        key: source.key,
        extractedText: source.extractedText,
      }));

      const rows = await tx.insert(attachment).values(values).returning({
        id: attachment.id,
        key: attachment.key,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
        extractedText: attachment.extractedText,
      });

      log.info(
        "Batch cloned {count} attachments for message (messageId: {messageId})",
        {
          count: rows.length,
          messageId: parsedTarget.data,
        },
      );

      return ok(
        rows.map((row, idx) => ({
          ...row,
          sourceId: sources[idx]?.id,
        })),
      );
    });
  },
);
