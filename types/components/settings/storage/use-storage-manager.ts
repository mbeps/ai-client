import type { STORAGE_TABS } from "@/components/settings/storage/use-storage-manager";
import type {
  StorageEntityListResult,
  StorageListResult,
  StorageSummary,
} from "@/types/settings/storage-stats";

export type StorageTab = (typeof STORAGE_TABS)[number];

export interface UseStorageManagerOptions {
  initialSummary: StorageSummary;
  initialList: StorageListResult;
  initialEntities: StorageEntityListResult;
}
