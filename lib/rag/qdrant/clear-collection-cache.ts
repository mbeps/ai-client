import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";

/** Clears the in-memory verified collections cache and resets the Qdrant client (used in tests). */
export function clearCollectionCache(): void {
  qdrantState.verifiedCollections.clear();
  qdrantState.bm25UnsupportedCollections.clear();
  qdrantState.pendingCollectionEnsures.clear();
  qdrantState.client = null;
}
