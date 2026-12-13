/**
 * RAG retrieval, graph traversal, and timeout configuration constants.
 */
export const RAG_CONFIG = {
  SEARCH_CANDIDATE_LIMIT: 20,
  LLM_TIMEOUT: {
    firstChunkMs: 180_000,
    stepMs: 300_000,
  },
  EMBEDDING_TIMEOUT_MS: 60_000,
  MAX_GRAPH_DOCS: 30,
  MAX_GRAPH_RELATIONS: 60,
} as const;
