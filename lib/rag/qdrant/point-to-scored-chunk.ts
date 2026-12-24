import type { ScoredChunk } from "@/types/rag/chunk-result";
import type { QdrantChunkPayload } from "@/types/rag/qdrant-chunk-payload";

/**
 * Maps a Qdrant query result point with payload into a ScoredChunk.
 *
 * @param point - Target point
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function pointToScoredChunk(point: {
  id: string | number;
  payload?: Record<string, unknown> | null;
}): ScoredChunk {
  const p = (point.payload || {}) as Partial<QdrantChunkPayload>;
  return {
    id: String(point.id),
    content: p.content ?? "",
    documentId: p.documentId ?? "",
    documentName: p.documentName ?? "",
    s3Key: p.s3Key ?? "",
    chunkIndex: p.chunkIndex ?? 0,
    kbId: p.kbId,
    kbName: p.kbName,
  };
}
