/**
 * Separate global and project memory lists returned by `retrieveRelevantMemories`
 * so callers cannot accidentally merge them without scope labels.
 */
export interface RetrievedMemories {
  global: string[];
  project: string[];
}

/**
 * Options for retrieving user and project memories.
 *
 * @author Maruf Bepary
 */
export interface RetrieveRelevantMemoriesOptions {
  /** Maximum memories to return per scope (default: 20). */
  limit?: number;
  /** Optional project ID whose scoped memories should be retrieved alongside global memories. */
  projectId?: string | null;
  /** Pre-resolved or concurrent memory-enabled flag to avoid duplicate settings queries. */
  memoryEnabled?: boolean | Promise<boolean>;
}
