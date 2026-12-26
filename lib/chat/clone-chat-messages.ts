import { and, eq, inArray } from "drizzle-orm";
import { isBuiltInAgentId } from "@/config/built-in-agents";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { subagentScratchpad } from "@/drizzle/schemas/subagent-schema";
import { can } from "@/lib/permissions/can";
import { getAccess } from "@/lib/permissions/get-access";
import type { ChatRow } from "@/types/chat/chat-row";
import type { CloneChatWithMessagesParams } from "@/types/lib/chat/clone-chat-messages";
import type { ResourceKind } from "@/types/sharing/resource-kind";

const INSERT_CHUNK_SIZE = 500;
const MAX_CHAT_TITLE_LENGTH = 255;

/**
 * Returns `id` if the user still has `use` permission on the referenced resource,
 * otherwise `null`. Built-in agents are always allowed.
 */
async function keepIfUsable(
  userId: string,
  kind: ResourceKind,
  id: string | null,
): Promise<string | null> {
  if (!id) return null;
  if (kind === "agent" && isBuiltInAgentId(id)) return id;
  const access = await getAccess(userId, kind, id);
  return access && can(access.role, kind, "use") ? id : null;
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

/**
 * Recursively rewrites persisted attachment IDs inside cloned tool result payloads.
 */
function remapAttachmentIdsInToolResults(
  value: unknown,
  attachmentIdMap: Map<string, string>,
): { value: unknown; changed: boolean } {
  if (value === null || value === undefined) {
    return { value, changed: false };
  }
  if (typeof value === "string") {
    const trimmed = value.trimStart();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
      return { value, changed: false };
    }
    try {
      const parsed = JSON.parse(value) as unknown;
      const inner = remapAttachmentIdsInToolResults(parsed, attachmentIdMap);
      return inner.changed
        ? { value: JSON.stringify(inner.value), changed: true }
        : { value, changed: false };
    } catch {
      return { value, changed: false };
    }
  }
  if (Array.isArray(value)) {
    let changed = false;
    const mapped = value.map((item) => {
      const inner = remapAttachmentIdsInToolResults(item, attachmentIdMap);
      if (inner.changed) changed = true;
      return inner.value;
    });
    return changed
      ? { value: mapped, changed: true }
      : { value, changed: false };
  }
  if (typeof value === "object") {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key === "attachmentId" && typeof val === "string") {
        const remapped = attachmentIdMap.get(val);
        if (remapped !== undefined && remapped !== val) {
          out[key] = remapped;
          changed = true;
        } else {
          out[key] = val;
        }
      } else {
        const inner = remapAttachmentIdsInToolResults(val, attachmentIdMap);
        if (inner.changed) changed = true;
        out[key] = inner.value;
      }
    }
    return changed ? { value: out, changed: true } : { value, changed: false };
  }
  return { value, changed: false };
}

/**
 * Clones message metadata JSON, dropping transient approvals and remapping
 * `parentUserMessageId` and tool-result attachment IDs.
 */
function remapMessageMetadata(
  raw: string | null,
  idMap: Map<string, string>,
  attachmentIdMap: Map<string, string>,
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

    if (attachmentIdMap.size > 0 && "toolResults" in obj) {
      const remapped = remapAttachmentIdsInToolResults(
        obj.toolResults,
        attachmentIdMap,
      );
      if (remapped.changed) {
        obj.toolResults = remapped.value;
      }
    }

    return JSON.stringify(obj);
  } catch {
    return raw;
  }
}

/**
 * Inserts rows sequentially in bounded batches of `INSERT_CHUNK_SIZE`.
 */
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

  const isCrossOwner = sourceChat.userId !== userId;
  const [projectId, agentId, knowledgebaseId] = isCrossOwner
    ? await Promise.all([
        keepIfUsable(userId, "project", sourceChat.projectId),
        keepIfUsable(userId, "agent", sourceChat.agentId),
        keepIfUsable(userId, "knowledgebase", sourceChat.knowledgebaseId),
      ])
    : [sourceChat.projectId, sourceChat.agentId, sourceChat.knowledgebaseId];

  const now = new Date();
  const [insertedChat] = await tx
    .insert(chat)
    .values({
      id: newChatId,
      title,
      userId,
      projectId,
      agentId,
      knowledgebaseId,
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

  const sourceMessageIds = sourceMessages.map((msg) => msg.id);

  // Pre-fetch and assign cloned attachment UUIDs before mapping message metadata
  // so toolResults.attachmentId stays linked; insert rows after messages for FK integrity.
  const sourceAttachments = await tx
    .select()
    .from(attachment)
    .where(inArray(attachment.messageId, sourceMessageIds));

  const attachmentIdMap = new Map<string, string>();
  for (const att of sourceAttachments) {
    attachmentIdMap.set(att.id, crypto.randomUUID());
  }

  const clonedMessages = sourceMessages.map((msg) => ({
    id: idMap.get(msg.id) as string,
    chatId: newChatId,
    role: msg.role,
    content: msg.content,
    parentId: msg.parentId ? (idMap.get(msg.parentId) ?? null) : null,
    metadata: remapMessageMetadata(msg.metadata, idMap, attachmentIdMap),
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
  }));

  await insertInChunks(clonedMessages, (batch) =>
    tx.insert(message).values(batch),
  );

  if (sourceAttachments.length > 0) {
    const clonedAttachments = sourceAttachments.map((att) => ({
      id: attachmentIdMap.get(att.id) as string,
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
