import type { z } from "zod";
import type {
  cleanupStorageSchema,
  deleteStorageItemsSchema,
  listStorageEntitiesSchema,
  listStorageItemsSchema,
  storageItemRefSchema,
} from "@/schemas/settings/storage";

/** Validated input for listing stored items with filters and pagination. */
export type ListStorageItemsInput = z.infer<typeof listStorageItemsSchema>;

/** Validated reference identifying a stored item for deletion or URL signing. */
export type StorageItemRef = z.infer<typeof storageItemRefSchema>;

/** Validated input for deleting one or more stored items. */
export type DeleteStorageItemsInput = z.infer<typeof deleteStorageItemsSchema>;

/** Validated input for running storage cleanup tasks. */
export type CleanupStorageInput = z.infer<typeof cleanupStorageSchema>;

/** Validated input for listing storage usage grouped by entity. */
export type ListStorageEntitiesInput = z.infer<
  typeof listStorageEntitiesSchema
>;
