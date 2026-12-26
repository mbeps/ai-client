import { EXECUTION_TIMEOUTS } from "@/config/execution-timeouts";

/**
 * RAG retrieval, graph traversal, and timeout configuration constants.
 */
export const RAG_CONFIG = {
  SEARCH_CANDIDATE_LIMIT: 20,
  LLM_TIMEOUT: EXECUTION_TIMEOUTS.LLM_STREAM,
  EMBEDDING_TIMEOUT_MS: 60_000,
  QDRANT_TIMEOUT_MS: 15_000,
  MAX_GRAPH_DOCS: 30,
  MAX_GRAPH_RELATIONS: 60,
} as const;
