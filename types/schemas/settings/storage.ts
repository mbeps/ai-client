import type { z } from "zod";
import type {
  cleanupStorageSchema,
  deleteStorageItemsSchema,
  listStorageEntitiesSchema,
  listStorageItemsSchema,
  storageItemRefSchema,
} from "@/schemas/settings/storage";

export type ListStorageItemsInput = z.infer<typeof listStorageItemsSchema>;

export type StorageItemRef = z.infer<typeof storageItemRefSchema>;

export type DeleteStorageItemsInput = z.infer<typeof deleteStorageItemsSchema>;

export type CleanupStorageInput = z.infer<typeof cleanupStorageSchema>;

export type ListStorageEntitiesInput = z.infer<
  typeof listStorageEntitiesSchema
>;
