import type { KbDocumentStatus } from "@/types/settings/dashboard-stats";

/** Logical origin of a user-owned S3-backed file. */
export type StorageSource = "chat" | "workflow" | "kb" | "unlinked";

/** Human-friendly file category used for visual breakdowns and filtering. */
export type StorageFileCategory =
  | "image"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "other";

/** Sort orders supported by the Storage file manager. */
export type StorageSort = "size_desc" | "newest" | "oldest" | "name_asc";

/** File count and byte totals for a single storage breakdown bucket. */
export interface StorageBucketTotals {
  count: number;
  bytes: number;
}

/** Storage footprint summary for a single knowledgebase. */
export interface StorageKnowledgebaseUsage {
  id: string;
  name: string;
  count: number;
  bytes: number;
}

/** Counts and byte totals for files eligible for cleanup. */
export interface StorageCleanupSummary {
  staleUnlinkedCount: number;
  staleUnlinkedBytes: number;
  failedKbDocCount: number;
  failedKbDocBytes: number;
}

/** Per-user storage quota metrics. */
export interface StorageQuota {
  usedBytes: number;
  /** Configured limit in bytes, or null when unlimited. */
  maxBytes: number | null;
  percentUsed: number;
  isFull: boolean;
}

/** Aggregated user-scoped storage metrics computed strictly from PostgreSQL. */
export interface StorageSummary {
  totalBytes: number;
  /** Estimated physical S3 bytes accounting for deduplicated attachment keys. */
  uniqueBytes: number;
  totalFiles: number;
  bySource: Record<StorageSource, StorageBucketTotals>;
  byCategory: Record<StorageFileCategory, StorageBucketTotals>;
  topKnowledgebases: StorageKnowledgebaseUsage[];
  cleanup: StorageCleanupSummary;
  quota: StorageQuota;
}

/** Single manageable file row across `attachment` and `kb_document`. */
export interface StorageItem {
  id: string;
  kind: "attachment" | "kb_document";
  source: StorageSource;
  name: string;
  mimeType: string;
  category: StorageFileCategory;
  size: number;
  createdAt: string;
  status?: KbDocumentStatus;
  parentId?: string;
  parentName?: string;
  isStale?: boolean;
}

/** Paginated list of manageable storage file items. */
export interface StorageListResult {
  items: StorageItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Summary returned after deleting one or more storage items. */
export interface StorageDeleteResult {
  deletedCount: number;
  freedBytes: number;
}

/** High-level workspace entity manageable from the Storage page. */
export type StorageEntityType =
  | "chat"
  | "project"
  | "workflow"
  | "knowledgebase"
  | "agent";

/** Single workspace entity row with aggregated storage footprint. */
export interface StorageEntityItem {
  id: string;
  type: StorageEntityType;
  name: string;
  bytes: number;
  fileCount: number;
  secondaryCount: number;
  secondaryLabel: string;
  updatedAt: string;
  /** True when deleting this entity also removes its associated files. */
  deletesFiles: boolean;
  href: string;
  subtitle?: string;
}

/** Paginated list of workspace entities with aggregated storage usage. */
export interface StorageEntityListResult {
  items: StorageEntityItem[];
  total: number;
  page: number;
  pageSize: number;
}
