import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

/**
 * KB record with denormalized documentCount and storageBytes computed via SQL aggregation (no N+1).
 *
 * @typedef {Object} KnowledgebaseWithCount
 * @property {KnowledgebaseRow} - All base KB fields
 * @property {number} documentCount - Total documents in KB
 * @property {number} storageBytes - Total size in bytes across all documents in KB
 */
export type KnowledgebaseWithCount = KnowledgebaseRow & {
  documentCount: number;
  storageBytes: number;
};
