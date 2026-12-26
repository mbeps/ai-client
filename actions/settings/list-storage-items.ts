"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import { categorizeStorageFile } from "@/lib/storage/categorize-file";
import {
  resolveAttachmentSource,
  STALE_UNLINKED_MAX_AGE_MS,
} from "@/lib/storage/storage-helpers";
import { listStorageItemsSchema } from "@/schemas/settings/storage";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { ListStorageItemsInput } from "@/types/schemas/settings/storage";
import type { KbDocumentStatus } from "@/types/settings/dashboard-stats";
import type {
  StorageFileCategory,
  StorageItem,
  StorageListResult,
  StorageSort,
  StorageSource,
} from "@/types/settings/storage-stats";

const DEFAULT_PAGE_SIZE = 25;

/**
 * Normalized filter criteria applied to in-memory storage item results.
 */
interface ItemFilters {
  sourceFilter: StorageSource | "all";
  categoryFilter: StorageFileCategory | "all";
  searchLower: string;
}

/**
 * Raw attachment row joined with optional chat metadata for storage listing.
 */
interface AttachmentRow {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
  messageId: string | null;
  workflowRunId: string | null;
  createdAt: Date;
  chatId: string | null;
  chatTitle: string | null;
}

/**
 * Raw knowledge base document row joined with KB metadata for storage listing.
 */
interface KbDocumentRow {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
  status: string;
  createdAt: Date;
  kbId: string;
  kbName: string;
}

/**
 * Compares two storage items according to the requested sort order.
 */
function compareItems(a: StorageItem, b: StorageItem, sort: StorageSort) {
  switch (sort) {
    case "size_desc":
      return b.size - a.size || b.createdAt.localeCompare(a.createdAt);
    case "newest":
      return b.createdAt.localeCompare(a.createdAt);
    case "oldest":
      return a.createdAt.localeCompare(b.createdAt);
    case "name_asc":
      return a.name.localeCompare(b.name);
  }
}

/**
 * Filters attachment rows and maps them into normalized `StorageItem` entries.
 */
function mapAttachmentRows(
  rows: AttachmentRow[],
  filters: ItemFilters,
  staleCutoff: Date,
): StorageItem[] {
  const items: StorageItem[] = [];
  for (const row of rows) {
    const source = resolveAttachmentSource(row.messageId, row.workflowRunId);
    if (filters.sourceFilter !== "all" && source !== filters.sourceFilter) {
      continue;
    }
    if (
      filters.searchLower &&
      !row.name.toLowerCase().includes(filters.searchLower)
    ) {
      continue;
    }
    const category = categorizeStorageFile(row.mimeType, row.name);
    if (
      filters.categoryFilter !== "all" &&
      category !== filters.categoryFilter
    ) {
      continue;
    }

    items.push({
      id: row.id,
      kind: "attachment",
      source,
      name: row.name,
      mimeType: row.mimeType,
      category,
      size: Math.max(0, Number(row.size ?? 0)),
      createdAt: row.createdAt.toISOString(),
      parentId:
        source === "chat"
          ? (row.chatId ?? undefined)
          : (row.workflowRunId ?? undefined),
      parentName: source === "chat" ? (row.chatTitle ?? undefined) : undefined,
      isStale: source === "unlinked" && row.createdAt < staleCutoff,
    });
  }
  return items;
}

/**
 * Filters knowledge base document rows and maps them into normalized `StorageItem` entries.
 */
function mapKbDocumentRows(
  rows: KbDocumentRow[],
  filters: ItemFilters,
): StorageItem[] {
  const items: StorageItem[] = [];
  for (const row of rows) {
    if (
      filters.searchLower &&
      !row.name.toLowerCase().includes(filters.searchLower)
    ) {
      continue;
    }
    const category = categorizeStorageFile(row.mimeType, row.name);
    if (
      filters.categoryFilter !== "all" &&
      category !== filters.categoryFilter
    ) {
      continue;
    }

    items.push({
      id: row.id,
      kind: "kb_document",
      source: "kb",
      name: row.name,
      mimeType: row.mimeType,
      category,
      size: Math.max(0, Number(row.size ?? 0)),
      createdAt: row.createdAt.toISOString(),
      status: row.status as KbDocumentStatus,
      parentId: row.kbId,
      parentName: row.kbName,
    });
  }
  return items;
}

/**
 * Lists user-owned S3-backed files (`attachment` and `kb_document`) with
 * search, source/category filtering, sorting, and offset pagination.
 * Intentionally omits `extractedText` so large document bodies never cross the wire.
 *
 * ponytail: merges and paginates filtered metadata rows in memory (ceiling: ~25k
 * files per user); upgrade path: SQL `UNION ALL` with `LIMIT`/`OFFSET`.
 */
export const listStorageItems = defineAction(
  async (
    input: ListStorageItemsInput = {},
  ): Promise<Result<StorageListResult, CommonError>> => {
    const session = await requireSession();
    const validated = listStorageItemsSchema.parse(input);
    const userId = session.user.id;
    const filters: ItemFilters = {
      sourceFilter: validated.source ?? "all",
      categoryFilter: validated.category ?? "all",
      searchLower: validated.search?.toLowerCase() ?? "",
    };
    const sort: StorageSort = validated.sort ?? "size_desc";
    const pageSize = validated.pageSize ?? DEFAULT_PAGE_SIZE;
    const page = validated.page ?? 1;
    const staleCutoff = new Date(Date.now() - STALE_UNLINKED_MAX_AGE_MS);

    const fetchAttachments = filters.sourceFilter !== "kb";
    const fetchKbDocs =
      filters.sourceFilter === "all" || filters.sourceFilter === "kb";

    const [attachmentRows, kbDocRows] = await Promise.all([
      fetchAttachments
        ? db
            .select({
              id: attachment.id,
              name: attachment.name,
              mimeType: attachment.mimeType,
              size: attachment.size,
              messageId: attachment.messageId,
              workflowRunId: attachment.workflowRunId,
              createdAt: attachment.createdAt,
              chatId: chat.id,
              chatTitle: chat.title,
            })
            .from(attachment)
            .leftJoin(message, eq(attachment.messageId, message.id))
            .leftJoin(chat, eq(message.chatId, chat.id))
            .where(eq(attachment.userId, userId))
        : Promise.resolve([]),
      fetchKbDocs
        ? db
            .select({
              id: kbDocument.id,
              name: kbDocument.name,
              mimeType: kbDocument.mimeType,
              size: kbDocument.size,
              status: kbDocument.status,
              createdAt: kbDocument.createdAt,
              kbId: knowledgebase.id,
              kbName: knowledgebase.name,
            })
            .from(kbDocument)
            .innerJoin(knowledgebase, eq(kbDocument.kbId, knowledgebase.id))
            .where(eq(kbDocument.userId, userId))
        : Promise.resolve([]),
    ]);

    const items = [
      ...mapAttachmentRows(attachmentRows, filters, staleCutoff),
      ...mapKbDocumentRows(kbDocRows, filters),
    ];

    items.sort((a, b) => compareItems(a, b, sort));

    const total = items.length;
    const offset = (page - 1) * pageSize;

    return ok({
      items: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
    });
  },
  { allowWhenStorageFull: true },
);
