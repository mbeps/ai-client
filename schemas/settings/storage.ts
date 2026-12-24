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

export const listStorageEntitiesSchema = z.object({
  search: z.string().trim().max(200).optional(),
  type: z.union([z.literal("all"), storageEntityTypeSchema]).optional(),
  sort: storageSortSchema.optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

export const listStorageItemsSchema = z.object({
  search: z.string().trim().max(200).optional(),
  source: z.union([z.literal("all"), storageSourceSchema]).optional(),
  category: z.union([z.literal("all"), storageFileCategorySchema]).optional(),
  sort: storageSortSchema.optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

export const storageItemRefSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["attachment", "kb_document"]),
});

export const deleteStorageItemsSchema = z.object({
  items: z.array(storageItemRefSchema).min(1).max(100),
});

export const cleanupStorageSchema = z.object({
  target: z.enum(["stale_unlinked", "failed_kb_docs"]),
});

export type ListStorageItemsInput = z.infer<typeof listStorageItemsSchema>;
export type StorageItemRef = z.infer<typeof storageItemRefSchema>;
export type DeleteStorageItemsInput = z.infer<typeof deleteStorageItemsSchema>;
export type CleanupStorageInput = z.infer<typeof cleanupStorageSchema>;
export type ListStorageEntitiesInput = z.infer<
  typeof listStorageEntitiesSchema
>;
