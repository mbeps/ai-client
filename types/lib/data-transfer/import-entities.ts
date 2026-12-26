import type { DbTransaction } from "@/types/db/db-transaction";
import type {
  ConflictStrategy,
  DataTransferSection,
  SectionImportCounts,
} from "@/types/schemas/data-transfer/data-transfer";

export interface ImportIdMaps {
  projectIdMap: Map<string, string>;
  agentIdMap: Map<string, string>;
  skillIdMap: Map<string, string>;
  promptIdMap: Map<string, string>;
  chatIdMap: Map<string, string>;
  mcpServerIdMap: Map<string, string>;
  modelKeyToId: Map<string, string>;
}

export interface OwnedEntitySets {
  kbIds: Set<string>;
  projectIds: Set<string>;
  agentIds: Set<string>;
  skillIds: Set<string>;
  promptIds: Set<string>;
  mcpServerIds: Set<string>;
}

export interface PendingScopeLink {
  id: string;
  isOverwrite: boolean;
  skillIds?: string[];
  promptIds?: string[];
  subagentIds?: string[];
}

export interface PendingReverseScopeLink {
  id: string;
  isOverwrite: boolean;
  projectIds?: string[];
  agentIds?: string[];
}

export interface ImportContext {
  tx: DbTransaction;
  userId: string;
  strategy: ConflictStrategy;
  counts: Record<DataTransferSection, SectionImportCounts>;
  warnings: string[];
  maps: ImportIdMaps;
  owned: OwnedEntitySets;
  strippedKbRefs: number;
  orphanedAttachmentKeys: string[];
}
