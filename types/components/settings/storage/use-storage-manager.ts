import type { STORAGE_TABS } from "@/components/settings/storage/use-storage-manager";
import type {
  StorageEntityListResult,
  StorageListResult,
  StorageSummary,
} from "@/types/settings/storage-stats";

/** Active tab identifier in the storage manager view. */
export type StorageTab = (typeof STORAGE_TABS)[number];

/** Initial SSR payloads passed to the storage manager state hook. */
export interface UseStorageManagerOptions {
  initialSummary: StorageSummary;
  initialList: StorageListResult;
  initialEntities: StorageEntityListResult;
}
