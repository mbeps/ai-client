/** Aggregate count row per chat for storage reporting. */
export interface StorageCountRow {
  chatId: string;
  count: number;
}

/** Aggregate attachment count and byte total per chat. */
export interface StorageChatAttRow {
  chatId: string;
  fileCount: number;
  bytes: string;
}

/** Aggregate run count per workflow for storage reporting. */
export interface StorageWorkflowRunRow {
  workflowId: string;
  count: number;
}

/** Aggregate attachment count and byte total per workflow. */
export interface StorageWorkflowAttRow {
  workflowId: string | null;
  fileCount: number;
  bytes: string;
}

/** Aggregate document count and byte total per knowledge base. */
export interface StorageKbDocAggRow {
  kbId: string;
  fileCount: number;
  bytes: string;
}

/** Minimal chat metadata row used to build storage entity summaries. */
export interface StorageChatRow {
  id: string;
  title: string | null;
  projectId: string | null;
  projectName: string | null;
  agentId: string | null;
  updatedAt: Date;
}

/** Minimal named entity row (workflow or knowledge base) for storage reporting. */
export interface StorageNamedEntityRow {
  id: string;
  name: string;
  updatedAt: Date;
}
