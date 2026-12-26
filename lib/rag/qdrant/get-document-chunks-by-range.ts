import type { QdrantClient } from "@qdrant/js-client-rest";
import { getKbChunkCollectionNames } from "@/lib/rag/qdrant/get-kb-chunk-collection-names";
import { pointToScoredChunk } from "@/lib/rag/qdrant/point-to-scored-chunk";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";
import type { ScoredChunk } from "@/types/rag/chunk-result";

const MAX_SCROLL_PAGES = 20;

/** Scrolls a single Qdrant collection up to `MAX_SCROLL_PAGES` and returns matching scored chunks. */
async function scrollCollectionChunks(
  client: QdrantClient,
  colName: string,
  must: Record<string, unknown>[],
  startIndex?: number,
  endIndex?: number,
): Promise<ScoredChunk[]> {
  const colChunks: ScoredChunk[] = [];
  let offset: string | number | Record<string, unknown> | null | undefined;
  let page = 0;

  while (page < MAX_SCROLL_PAGES) {
    const res = await client.scroll(colName, {
      filter: { must },
      limit: 250,
      ...(offset !== undefined ? { offset } : {}),
      with_payload: true,
    });

    for (const point of res.points || []) {
      const chunk = pointToScoredChunk(point);
      if (startIndex !== undefined && chunk.chunkIndex < startIndex) continue;
      if (endIndex !== undefined && chunk.chunkIndex > endIndex) continue;
      colChunks.push(chunk);
    }

    offset = res.next_page_offset;
    page++;
    if (offset === null || offset === undefined) break;
  }

  return colChunks;
}

/**
 * Fetches chunk points for a document across collections, filtered by chunkIndex range and sorted ascending.
 *
 * @param documentId - Target document UUID
 * @param kbIds - Scoped knowledge base UUIDs
 * @param startIndex - Optional inclusive lower bound chunk index
 * @param endIndex - Optional inclusive upper bound chunk index
 * @returns Array of ScoredChunk objects sorted ascending by chunkIndex
 * @author Maruf Bepary
 */
export async function getDocumentChunksByRange(
  documentId: string,
  kbIds: string[],
  startIndex?: number,
  endIndex?: number,
): Promise<ScoredChunk[]> {
  if (qdrantState.isDisabled() || kbIds.length === 0) return [];

  const client = qdrantState.getClient();
  const colNames = await getKbChunkCollectionNames(client);
  const chunks: ScoredChunk[] = [];

  const must: Record<string, unknown>[] = [
    { key: "documentId", match: { value: documentId } },
    { key: "kbId", match: { any: kbIds } },
  ];
  if (startIndex !== undefined || endIndex !== undefined) {
    must.push({
      key: "chunkIndex",
      range: {
        ...(startIndex !== undefined ? { gte: startIndex } : {}),
        ...(endIndex !== undefined ? { lte: endIndex } : {}),
      },
    });
  }

  for (const colName of colNames) {
    const colChunks = await scrollCollectionChunks(
      client,
      colName,
      must,
      startIndex,
      endIndex,
    );
    if (colChunks.length > 0) {
      chunks.push(...colChunks);
      break;
    }
  }

  return chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
}
