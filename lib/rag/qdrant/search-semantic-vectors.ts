import { ensureQdrantCollection } from "@/lib/rag/qdrant/ensure-qdrant-collection";
import { pointToScoredChunk } from "@/lib/rag/qdrant/point-to-scored-chunk";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";
import type { ScoredChunk } from "@/types/rag/chunk-result";

/**
 * Performs semantic vector search on Qdrant, filtered by knowledge base IDs and optional document IDs.
 *
 * @param dimensions Embedding vector dimensionality
 * @param vector Query embedding vector
 * @param kbIds Knowledge base UUIDs to scope retrieval
 * @param limit Maximum candidate results to return
 * @param documentIds Optional document UUIDs to scope retrieval
 * @returns Array of ScoredChunk objects sorted by similarity
 */
export async function searchSemanticVectors(
  dimensions: number,
  vector: number[],
  kbIds: string[],
  limit: number,
  documentIds?: string[],
): Promise<ScoredChunk[]> {
  if (qdrantState.isDisabled() || kbIds.length === 0) return [];

  const collectionName = await ensureQdrantCollection(dimensions);
  const must: Record<string, unknown>[] = [
    { key: "kbId", match: { any: kbIds } },
  ];
  if (documentIds?.length) {
    must.push({ key: "documentId", match: { any: documentIds } });
  }

  const res = await qdrantState.getClient().query(collectionName, {
    query: vector,
    filter: { must },
    limit,
    with_payload: true,
  });

  return (res.points || []).map(pointToScoredChunk);
}
