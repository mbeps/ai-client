import { and, eq, inArray } from "drizzle-orm";
import type { db as dbClient } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import type { ChatRow } from "@/types/chat/chat-row";
import type { MessageRow } from "@/types/message/message-row";

const INSERT_CHUNK_SIZE = 500;
const MAX_CHAT_TITLE_LENGTH = 255;

type DbTransaction = Parameters<Parameters<typeof dbClient.transaction>[0]>[0];

export interface CloneChatWithMessagesParams {
  tx: DbTransaction;
  userId: string;
  sourceChat: ChatRow;
  sourceMessages: MessageRow[];
  currentLeafSourceId: string | null;
  title: string;
  forkedFromChatId: string | null;
  forkedFromMessageId: string | null;
  forkGroupId: string | null;
}

/**
 * Formats a derived chat title (e.g. fork or copy) while respecting the 255-char limit.
 */
export function formatDerivedChatTitle(
  sourceTitle: string,
  suffix: string,
): string {
  const maxBaseLength = Math.max(0, MAX_CHAT_TITLE_LENGTH - suffix.length);
  return `${sourceTitle.slice(0, maxBaseLength)}${suffix}`;
}

function remapMessageMetadata(
  raw: string | null,
  idMap: Map<string, string>,
): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return raw;
    }
    const obj = { ...(parsed as Record<string, unknown>) };
    delete obj.pendingApprovals;

    if (typeof obj.parentUserMessageId === "string") {
      const remapped = idMap.get(obj.parentUserMessageId);
      if (remapped) {
        obj.parentUserMessageId = remapped;
      } else {
        delete obj.parentUserMessageId;
      }
    }

    return JSON.stringify(obj);
  } catch {
    return raw;
  }
}

async function insertInChunks<T>(
  rows: T[],
  insertBatch: (batch: T[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_CHUNK_SIZE) {
    await insertBatch(rows.slice(i, i + INSERT_CHUNK_SIZE));
  }
}

/**
 * Clones a chat and the provided messages, attachments (reusing S3 keys), and
 * subagent scratchpad rows inside an existing database transaction.
 */
export async function cloneChatWithMessages(
  params: CloneChatWithMessagesParams,
): Promise<ChatRow> {
  const {
    tx,
    userId,
    sourceChat,
    sourceMessages,
    currentLeafSourceId,
    title,
    forkedFromChatId,
    forkedFromMessageId,
    forkGroupId,
  } = params;

  const newChatId = crypto.randomUUID();
  const idMap = new Map<string, string>();
  for (const msg of sourceMessages) {
    idMap.set(msg.id, crypto.randomUUID());
  }

  const currentLeafId = currentLeafSourceId
    ? (idMap.get(currentLeafSourceId) ?? null)
    : null;
  const forkPointMessageId = forkedFromMessageId
    ? (idMap.get(forkedFromMessageId) ?? null)
    : null;

  const now = new Date();
  const [insertedChat] = await tx
    .insert(chat)
    .values({
      id: newChatId,
      title,
      userId,
      projectId: sourceChat.projectId,
      agentId: sourceChat.agentId,
      knowledgebaseId: sourceChat.knowledgebaseId,
      workflowId: null,
      currentLeafId,
      forkedFromChatId,
      forkedFromMessageId,
      forkPointMessageId,
      forkGroupId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (sourceMessages.length === 0) {
    return insertedChat as ChatRow;
  }

  const clonedMessages = sourceMessages.map((msg) => ({
    id: idMap.get(msg.id) as string,
    chatId: newChatId,
    role: msg.role,
    content: msg.content,
    parentId: msg.parentId ? (idMap.get(msg.parentId) ?? null) : null,
    metadata: remapMessageMetadata(msg.metadata, idMap),
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
  }));

  await insertInChunks(clonedMessages, (batch) =>
    tx.insert(message).values(batch),
  );

  const sourceMessageIds = sourceMessages.map((msg) => msg.id);

  const sourceAttachments = await tx
    .select()
    .from(attachment)
    .where(inArray(attachment.messageId, sourceMessageIds));

  if (sourceAttachments.length > 0) {
    const clonedAttachments = sourceAttachments.map((att) => ({
      id: crypto.randomUUID(),
      messageId: att.messageId ? (idMap.get(att.messageId) ?? null) : null,
      workflowRunId: null,
      userId,
      name: att.name,
      mimeType: att.mimeType,
      size: att.size,
      key: att.key,
      extractedText: att.extractedText,
      createdAt: att.createdAt,
    }));

    await insertInChunks(clonedAttachments, (batch) =>
      tx.insert(attachment).values(batch),
    );
  }

  const sourceScratchpads = await tx
    .select()
    .from(subagentScratchpad)
    .where(
      and(
        eq(subagentScratchpad.chatId, sourceChat.id),
        inArray(subagentScratchpad.messageId, sourceMessageIds),
      ),
    );

  if (sourceScratchpads.length > 0) {
    const clonedScratchpads = sourceScratchpads.map((row) => ({
      id: crypto.randomUUID(),
      chatId: newChatId,
      messageId: idMap.get(row.messageId) as string,
      filePath: row.filePath,
      content: row.content,
      writtenByRole: row.writtenByRole,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));

    await insertInChunks(clonedScratchpads, (batch) =>
      tx.insert(subagentScratchpad).values(batch),
    );
  }

  return insertedChat as ChatRow;
}
