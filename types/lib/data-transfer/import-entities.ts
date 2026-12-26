import type { DbTransaction } from "@/types/db/db-transaction";
import type {
  ConflictStrategy,
  DataTransferSection,
  SectionImportCounts,
} from "@/types/schemas/data-transfer/data-transfer";

/** Lookup maps translating source archive IDs to newly inserted database IDs. */
export interface ImportIdMaps {
  projectIdMap: Map<string, string>;
  agentIdMap: Map<string, string>;
  skillIdMap: Map<string, string>;
  promptIdMap: Map<string, string>;
  chatIdMap: Map<string, string>;
  mcpServerIdMap: Map<string, string>;
  modelKeyToId: Map<string, string>;
}

/** Sets of entity IDs currently owned by the importing user. */
export interface OwnedEntitySets {
  kbIds: Set<string>;
  projectIds: Set<string>;
  agentIds: Set<string>;
  skillIds: Set<string>;
  promptIds: Set<string>;
  mcpServerIds: Set<string>;
}

/** Deferred link update from a project or agent to scoped child entities. */
export interface PendingScopeLink {
  id: string;
  isOverwrite: boolean;
  skillIds?: string[];
  promptIds?: string[];
  subagentIds?: string[];
}

/** Deferred link update from a scoped entity back to its parent projects or agents. */
export interface PendingReverseScopeLink {
  id: string;
  isOverwrite: boolean;
  projectIds?: string[];
  agentIds?: string[];
}

/** Shared transaction state passed across entity importers during a data transfer import. */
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
