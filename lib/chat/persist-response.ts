import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "persist"]);

/**
 * Represents persist assistant response params.
 *
 * @author Maruf Bepary
 */
type PersistAssistantResponseParams = {
  chatId: string;
  assistantMessageId: string;
  content: string;
  parentId: string | undefined;
  metadata: string | null;
  userId?: string;
  attachmentIds?: string[];
};

/**
 * Attaches staged attachment rows to the persisted assistant message ID.
 */
async function linkStagedAttachments(
  executor: Pick<typeof db, "update">,
  userId: string | undefined,
  assistantMessageId: string,
  attachmentIds: string[] | undefined,
): Promise<void> {
  if (!userId || !attachmentIds?.length) return;
  await executor
    .update(attachment)
    .set({ messageId: assistantMessageId })
    .where(
      and(
        inArray(attachment.id, attachmentIds),
        eq(attachment.userId, userId),
        isNull(attachment.messageId),
      ),
    );
}

/**
 * Persists the assistant's response to the database: 1. Checks if an assistant reply for this `parentId` (user message) already exists — if so, the client already persisted a partial response on stop and we skip to avoid overwriting it. 2. Inserts a new `message` row with role `assistant`. 3. Updates the parent `chat` row's `currentLeafId` so the tree points to the new leaf. Both insert and update share the same `chatId` and `assistantMessageId` — they are intentionally sequential to avoid a race where the leaf points to a message that hasn't been inserted yet.
 *
 * @param params - Target params
 * @returns true if the message was inserted and chat updated, false if skipped due to existing partial response, conflict, or concurrent chat deletion.
 * @author Maruf Bepary
 */
export async function persistAssistantResponse(
  params: PersistAssistantResponseParams,
): Promise<boolean> {
  const {
    chatId,
    assistantMessageId,
    content,
    parentId,
    metadata,
    userId,
    attachmentIds,
  } = params;

  try {
    return await db.transaction(async (tx) => {
      if (parentId) {
        const [parentExists] = await tx
          .select({ id: message.id })
          .from(message)
          .where(and(eq(message.id, parentId), eq(message.chatId, chatId)))
          .limit(1);

        if (!parentExists) {
          log.info(
            "Parent message deleted concurrently; skipping assistant persistence (chatId: {chatId}, parentId: {parentId})",
            { chatId, parentId },
          );
          return false;
        }

        // If the client already persisted a partial message (user pressed Stop),
        // skip insertion to avoid overwriting the saved partial content, but
        // still link any staged attachments so cleanup does not delete them.
        const [existing] = await tx
          .select({ id: message.id })
          .from(message)
          .where(
            and(
              eq(message.chatId, chatId),
              eq(message.parentId, parentId),
              eq(message.role, "assistant"),
            ),
          )
          .limit(1);

        if (existing) {
          await linkStagedAttachments(tx, userId, existing.id, attachmentIds);
          return false;
        }
      }

      const [inserted] = await tx
        .insert(message)
        .values({
          id: assistantMessageId,
          chatId,
          role: "assistant",
          content,
          parentId: parentId ?? null,
          metadata,
        })
        .onConflictDoNothing()
        .returning({ id: message.id });

      if (!inserted) {
        return false;
      }

      await linkStagedAttachments(
        tx,
        userId,
        assistantMessageId,
        attachmentIds,
      );

      await tx
        .update(chat)
        .set({ currentLeafId: assistantMessageId, updatedAt: new Date() })
        .where(eq(chat.id, chatId));

      return true;
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown> | null;
    const cause = err?.cause as Record<string, unknown> | undefined;
    const code = err?.code ?? cause?.code;
    const messageText =
      String(err?.message ?? "") + String(cause?.message ?? "");

    const isFkViolation =
      code === "23503" ||
      messageText.includes("foreign key constraint") ||
      messageText.includes("message_chat_id_chat_id_fk");

    if (isFkViolation) {
      log.info(
        "Chat or parent message was deleted concurrently; skipping assistant message persistence (chatId: {chatId})",
        { chatId, assistantMessageId, parentId },
      );
      return false;
    }
    throw error;
  }
}

/**
 * Parameters for updating an existing assistant message row in PostgreSQL.
 */
type UpdateAssistantResponseParams = {
  messageId: string;
  chatId: string;
  content: string;
  metadata: string | null;
  userId?: string;
  attachmentIds?: string[];
};

/**
 * Updates `content`, `metadata`, and `updatedAt` on an existing assistant
 * message row (e.g. when resuming a parked tool approval round or updating
 * `pendingApprovals` during a subagent pause).
 *
 * @param params - Target message identifiers and updated payload.
 * @returns `true` if the assistant message row was found and updated, `false` otherwise.
 */
export async function updateAssistantResponse(
  params: UpdateAssistantResponseParams,
): Promise<boolean> {
  const { messageId, chatId, content, metadata, userId, attachmentIds } =
    params;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(message)
      .set({
        content,
        metadata,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(message.id, messageId),
          eq(message.chatId, chatId),
          eq(message.role, "assistant"),
        ),
      )
      .returning({ id: message.id });

    if (!updated) return false;

    await linkStagedAttachments(tx, userId, messageId, attachmentIds);

    return true;
  });
}

/**
 * Persists a new assistant response or updates an existing parked/partial row.
 *
 * @param params - Target message identifiers, payload, and update flag
 * @returns `true` if persisted or updated, `false` otherwise
 */
export async function saveOrUpdateAssistantResponse(params: {
  chatId: string;
  assistantMessageId: string;
  parentId: string | undefined;
  content: string;
  metadata: string | null;
  isUpdate?: boolean;
  userId?: string;
  attachmentIds?: string[];
}): Promise<boolean> {
  if (params.isUpdate) {
    return updateAssistantResponse({
      messageId: params.assistantMessageId,
      chatId: params.chatId,
      content: params.content,
      metadata: params.metadata,
      userId: params.userId,
      attachmentIds: params.attachmentIds,
    });
  }
  return persistAssistantResponse({
    chatId: params.chatId,
    assistantMessageId: params.assistantMessageId,
    content: params.content,
    parentId: params.parentId,
    metadata: params.metadata,
    userId: params.userId,
    attachmentIds: params.attachmentIds,
  });
}
