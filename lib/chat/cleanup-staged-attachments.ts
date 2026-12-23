import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, message } from "@/drizzle/schemas/chat-schema";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";

/** Parameters for linking staged attachments to an existing assistant message or deleting them. */
export interface ReconcileStagedAttachmentsParams {
  userId?: string;
  chatId: string;
  userMessageId?: string;
  assistantMessageId?: string;
  stagedAttachmentIds: readonly string[];
  stagedAttachmentKeys: readonly string[];
}

/**
 * Deletes unlinked staged attachment rows created during an aborted or failed
 * chat turn and sweeps any orphaned S3 objects.
 */
export async function cleanupStagedAttachments(
  userId: string,
  stagedAttachmentIds: readonly string[],
  stagedAttachmentKeys: readonly string[],
): Promise<void> {
  if (stagedAttachmentIds.length > 0) {
    await db
      .delete(attachment)
      .where(
        and(
          inArray(attachment.id, [...stagedAttachmentIds]),
          eq(attachment.userId, userId),
          isNull(attachment.messageId),
        ),
      );
  }

  if (stagedAttachmentKeys.length > 0) {
    await sweepOrphanedAttachmentKeys([...stagedAttachmentKeys]);
  }
}

async function findExistingAssistantMessageId(
  chatId: string,
  userMessageId?: string,
  assistantMessageId?: string,
): Promise<string | null> {
  if (assistantMessageId) {
    const res = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(eq(message.id, assistantMessageId), eq(message.chatId, chatId)),
      )
      .limit(1);
    const byId = Array.isArray(res) ? res[0] : undefined;
    if (byId) return byId.id;
  }

  if (userMessageId) {
    const res = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(
          eq(message.chatId, chatId),
          eq(message.parentId, userMessageId),
          eq(message.role, "assistant"),
        ),
      )
      .limit(1);
    const existing = Array.isArray(res) ? res[0] : undefined;
    if (existing) return existing.id;
  }

  return null;
}

/**
 * Reconciles staged attachments when server-side persistence skips insertion or fails.
 * If an assistant message already exists (e.g. client persisted a partial response on Stop),
 * links the staged attachments to that row instead of deleting their S3 objects.
 */
export async function reconcileStagedAttachments(
  params: ReconcileStagedAttachmentsParams,
): Promise<void> {
  const {
    userId,
    chatId,
    userMessageId,
    assistantMessageId,
    stagedAttachmentIds,
    stagedAttachmentKeys,
  } = params;

  if (
    !userId ||
    (stagedAttachmentIds.length === 0 && stagedAttachmentKeys.length === 0)
  ) {
    return;
  }

  const existingId = await findExistingAssistantMessageId(
    chatId,
    userMessageId,
    assistantMessageId,
  );

  if (existingId) {
    if (stagedAttachmentIds.length > 0) {
      await db
        .update(attachment)
        .set({ messageId: existingId })
        .where(
          and(
            inArray(attachment.id, [...stagedAttachmentIds]),
            eq(attachment.userId, userId),
            isNull(attachment.messageId),
          ),
        );
    }
    return;
  }

  await cleanupStagedAttachments(
    userId,
    stagedAttachmentIds,
    stagedAttachmentKeys,
  );
}
