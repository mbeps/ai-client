import { ensureQdrantCollection } from "@/lib/rag/qdrant/ensure-qdrant-collection";
import { pointToScoredChunk } from "@/lib/rag/qdrant/point-to-scored-chunk";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";
import type { ScoredChunk } from "@/types/rag/chunk-result";

/**
 * Performs full-text keyword search on Qdrant chunk text, filtered by KB IDs and optional doc IDs.
 *
 * @param dimensions Embedding vector dimensionality
 * @param queryText Search query text
 * @param kbIds Knowledge base UUIDs to scope retrieval
 * @param limit Maximum candidate results to return
 * @param documentIds Optional document UUIDs to scope retrieval
 * @returns Array of ScoredChunk objects matching text query
 */
export async function searchKeywordChunks(
  dimensions: number,
  queryText: string,
  kbIds: string[],
  limit: number,
  documentIds?: string[],
): Promise<ScoredChunk[]> {
  if (qdrantState.isDisabled() || kbIds.length === 0 || !queryText.trim())
    return [];

  const collectionName = await ensureQdrantCollection(dimensions);
  const baseMust: Record<string, unknown>[] = [
    { key: "kbId", match: { any: kbIds } },
  ];
  if (documentIds?.length) {
    baseMust.push({ key: "documentId", match: { any: documentIds } });
  }

  const client = qdrantState.getClient();
  if (!qdrantState.bm25UnsupportedCollections.has(collectionName)) {
    try {
      const res = await client.query(collectionName, {
        query: { text: queryText },
        using: "content",
        filter: { must: baseMust },
        limit,
        with_payload: true,
      });
      return (res.points || []).map(pointToScoredChunk);
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      if (status !== 400 && status !== 422) {
        throw err;
      }
      qdrantState.bm25UnsupportedCollections.add(collectionName);
    }
  }

  const fallbackRes = await client.query(collectionName, {
    filter: {
      must: [...baseMust, { key: "content", match: { text: queryText } }],
    },
    limit,
    with_payload: true,
  });

  return (fallbackRes.points || []).map(pointToScoredChunk);
}
