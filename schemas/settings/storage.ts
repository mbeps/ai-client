import { z } from "zod";

const storageSourceSchema = z.enum(["chat", "workflow", "kb", "unlinked"]);

const storageFileCategorySchema = z.enum([
  "image",
  "pdf",
  "document",
  "spreadsheet",
  "other",
]);

const storageSortSchema = z.enum(["size_desc", "newest", "oldest", "name_asc"]);

const storageEntityTypeSchema = z.enum([
  "chat",
  "project",
  "workflow",
  "knowledgebase",
  "agent",
]);

/**
 * Validation schema for querying paginated storage usage grouped by entity.
 *
 * @author Maruf Bepary
 */
export const listStorageEntitiesSchema = z.object({
  search: z.string().trim().max(200).optional(),
  type: z.union([z.literal("all"), storageEntityTypeSchema]).optional(),
  sort: storageSortSchema.optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

/**
 * Validation schema for querying paginated storage items across sources and categories.
 *
 * @author Maruf Bepary
 */
export const listStorageItemsSchema = z.object({
  search: z.string().trim().max(200).optional(),
  source: z.union([z.literal("all"), storageSourceSchema]).optional(),
  category: z.union([z.literal("all"), storageFileCategorySchema]).optional(),
  sort: storageSortSchema.optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

/**
 * Validation schema identifying a single stored item by ID and backing table kind.
 *
 * @author Maruf Bepary
 */
export const storageItemRefSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["attachment", "kb_document"]),
});

/**
 * Validation schema for bulk-deleting up to 100 storage items in one request.
 *
 * @author Maruf Bepary
 */
export const deleteStorageItemsSchema = z.object({
  items: z.array(storageItemRefSchema).min(1).max(100),
});

/**
 * Validation schema for running automated storage cleanup actions.
 *
 * @author Maruf Bepary
 */
export const cleanupStorageSchema = z.object({
  target: z.enum(["stale_unlinked", "failed_kb_docs"]),
});
