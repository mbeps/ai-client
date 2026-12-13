import { QdrantClient } from "@qdrant/js-client-rest";
import { env } from "@/config/env";
import { getLogger } from "@/lib/logger";
import type { ScoredChunk } from "@/types/rag/chunk-result";

const log = getLogger(["app", "rag", "qdrant"]);

/** In-memory cache of verified collections to avoid redundant HTTP collectionExists calls. */
const verifiedCollections = new Set<string>();
const bm25UnsupportedCollections = new Set<string>();
const pendingCollectionEnsures = new Map<string, Promise<string>>();

const QDRANT_UPSERT_BATCH_SIZE = 150;
const MAX_SCROLL_PAGES = 20;

/** Clears the in-memory verified collections cache and resets the Qdrant client (used in tests). */
export function clearCollectionCache(): void {
  verifiedCollections.clear();
  bm25UnsupportedCollections.clear();
  pendingCollectionEnsures.clear();
  qdrantClient = null;
}

/**
 * Payload schema stored alongside vectors in Qdrant points.
 */
export type QdrantChunkPayload = {
  content: string;
  kbId: string;
  documentId: string;
  chunkIndex: number;
  tokenCount: number;
  documentName: string;
  kbName: string;
  s3Key: string;
};

/** Lazily instantiated Qdrant client singleton. */
let qdrantClient: QdrantClient | null = null;

function isQdrantDisabled(): boolean {
  return env.RAG_MODE === "file_read" || !env.QDRANT_URL;
}

function getQdrantClient(): QdrantClient {
  if (!qdrantClient) {
    qdrantClient = new QdrantClient({
      url: env.QDRANT_URL,
      apiKey: env.QDRANT_API_KEY || undefined,
    });
  }
  return qdrantClient;
}

/**
 * Derives the collection name for a given embedding vector dimensionality.
 *
 * @param dimensions Vector dimensionality (e.g. 1024, 1536, 2048)
 * @returns Partitioned collection name
 */
export function getCollectionName(dimensions: number): string {
  return `kb_chunks_${dimensions}`;
}

/**
 * Maps a Qdrant query result point with payload into a ScoredChunk.
 *
 * @param point - Target point
 * @returns The resolved result
 * @author Maruf Bepary
 */
function pointToScoredChunk(point: {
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

/**
 * Ensures the Qdrant collection exists for the specified vector dimensionality,
 * creating it and payload indexes (keyword on kbId/documentId, full-text on content) if absent.
 * Uses an in-memory cache to avoid duplicate network collectionExists checks.
 *
 * @param dimensions Embedding vector size
 * @returns Collection name
 */
export async function ensureQdrantCollection(
  dimensions: number,
): Promise<string> {
  const collectionName = getCollectionName(dimensions);
  if (isQdrantDisabled() || verifiedCollections.has(collectionName)) {
    return collectionName;
  }

  const inflight = pendingCollectionEnsures.get(collectionName);
  if (inflight) {
    return inflight;
  }

  const ensurePromise = (async () => {
    const client = getQdrantClient();
    const existsRes = await client.collectionExists(collectionName);
    const exists =
      typeof existsRes === "boolean" ? existsRes : existsRes?.exists;

    if (!exists) {
      log.info("Creating Qdrant collection {collection} (dimensions: {dim})", {
        collection: collectionName,
        dim: dimensions,
      });

      try {
        await client.createCollection(collectionName, {
          vectors: {
            size: dimensions,
            distance: "Cosine",
          },
        });
      } catch (err) {
        const status = (err as { status?: number } | null)?.status;
        if (status !== 409) {
          throw err;
        }
      }

      const indexes: Array<{
        field_name: string;
        field_schema:
          | "keyword"
          | "text"
          | "integer"
          | {
              type: "text";
              tokenizer: "word";
              lowercase: true;
              scoring: true;
            };
      }> = [
        { field_name: "kbId", field_schema: "keyword" },
        { field_name: "documentId", field_schema: "keyword" },
        {
          field_name: "content",
          field_schema: {
            type: "text",
            tokenizer: "word",
            lowercase: true,
            scoring: true,
          },
        },
        { field_name: "chunkIndex", field_schema: "integer" },
      ];
      for (const idx of indexes) {
        await client.createPayloadIndex(collectionName, idx);
      }
    } else {
      await Promise.all([
        client
          .createPayloadIndex(collectionName, {
            field_name: "content",
            field_schema: {
              type: "text",
              tokenizer: "word",
              lowercase: true,
              scoring: true,
            },
          })
          .catch(() => {}),
        client
          .createPayloadIndex(collectionName, {
            field_name: "chunkIndex",
            field_schema: "integer",
          })
          .catch(() => {}),
      ]);
    }

    verifiedCollections.add(collectionName);
    return collectionName;
  })().finally(() => {
    pendingCollectionEnsures.delete(collectionName);
  });

  pendingCollectionEnsures.set(collectionName, ensurePromise);
  return ensurePromise;
}

/**
 * Upserts chunk points (vector + metadata payload) into Qdrant.
 *
 * @param dimensions Vector dimensionality
 * @param points Array of points to upsert
 */
export async function upsertChunkPoints(
  dimensions: number,
  points: Array<{
    id: string;
    vector: number[];
    payload: QdrantChunkPayload;
  }>,
): Promise<void> {
  if (isQdrantDisabled() || points.length === 0) return;

  const collectionName = await ensureQdrantCollection(dimensions);
  const client = getQdrantClient();
  for (let i = 0; i < points.length; i += QDRANT_UPSERT_BATCH_SIZE) {
    const batch = points.slice(i, i + QDRANT_UPSERT_BATCH_SIZE);
    await client.upsert(collectionName, { wait: true, points: batch });
  }
  log.debug("Upserted {count} points into Qdrant {collection}", {
    count: points.length,
    collection: collectionName,
  });
}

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
  if (isQdrantDisabled() || kbIds.length === 0) return [];

  const collectionName = await ensureQdrantCollection(dimensions);
  const must: Record<string, unknown>[] = [
    { key: "kbId", match: { any: kbIds } },
  ];
  if (documentIds?.length) {
    must.push({ key: "documentId", match: { any: documentIds } });
  }

  const res = await getQdrantClient().query(collectionName, {
    query: vector,
    filter: { must },
    limit,
    with_payload: true,
  });

  return (res.points || []).map(pointToScoredChunk);
}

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
  if (isQdrantDisabled() || kbIds.length === 0 || !queryText.trim()) return [];

  const collectionName = await ensureQdrantCollection(dimensions);
  const baseMust: Record<string, unknown>[] = [
    { key: "kbId", match: { any: kbIds } },
  ];
  if (documentIds?.length) {
    baseMust.push({ key: "documentId", match: { any: documentIds } });
  }

  const client = getQdrantClient();
  if (!bm25UnsupportedCollections.has(collectionName)) {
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
      bm25UnsupportedCollections.add(collectionName);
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

async function getKbChunkCollectionNames(
  client: QdrantClient,
): Promise<string[]> {
  const collectionsRes = await client.getCollections();
  return collectionsRes.collections
    .map((col) => col.name)
    .filter((name) => name.startsWith("kb_chunks_"));
}

async function deletePointsByFilter(
  filter: Record<string, unknown>,
): Promise<void> {
  if (isQdrantDisabled()) return;

  const client = getQdrantClient();
  const targetCols = await getKbChunkCollectionNames(client);
  await Promise.all(
    targetCols.map((colName) =>
      client.delete(colName, {
        wait: true,
        filter,
      }),
    ),
  );
}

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
  if (isQdrantDisabled() || kbIds.length === 0) return [];

  const client = getQdrantClient();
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

/**
 * Deletes all points belonging to a specific document across all chunk collections.
 *
 * @param documentId Document UUID
 */
export async function deletePointsByDocumentId(
  documentId: string,
): Promise<void> {
  await deletePointsByFilter({
    must: [{ key: "documentId", match: { value: documentId } }],
  });
}

/**
 * Deletes all points belonging to the specified knowledge base IDs across all chunk collections.
 *
 * @param kbIds Knowledge base UUIDs
 */
export async function deletePointsByKbIds(kbIds: string[]): Promise<void> {
  if (kbIds.length === 0) return;

  await deletePointsByFilter({
    must: [{ key: "kbId", match: { any: kbIds } }],
  });
}
