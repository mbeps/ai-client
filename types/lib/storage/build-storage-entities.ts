export interface StorageCountRow {
  chatId: string;
  count: number;
}

export interface StorageChatAttRow {
  chatId: string;
  fileCount: number;
  bytes: string;
}

export interface StorageWorkflowRunRow {
  workflowId: string;
  count: number;
}

export interface StorageWorkflowAttRow {
  workflowId: string | null;
  fileCount: number;
  bytes: string;
}

export interface StorageKbDocAggRow {
  kbId: string;
  fileCount: number;
  bytes: string;
}

export interface StorageChatRow {
  id: string;
  title: string | null;
  projectId: string | null;
  projectName: string | null;
  agentId: string | null;
  updatedAt: Date;
}

export interface StorageNamedEntityRow {
  id: string;
  name: string;
  updatedAt: Date;
}
