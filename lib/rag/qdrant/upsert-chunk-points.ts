import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "rag", "qdrant"]);

import { ensureQdrantCollection } from "@/lib/rag/qdrant/ensure-qdrant-collection";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";
import type { QdrantChunkPayload } from "@/types/rag/qdrant-chunk-payload";

const QDRANT_UPSERT_BATCH_SIZE = 150;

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
  if (qdrantState.isDisabled() || points.length === 0) return;

  const collectionName = await ensureQdrantCollection(dimensions);
  const client = qdrantState.getClient();
  for (let i = 0; i < points.length; i += QDRANT_UPSERT_BATCH_SIZE) {
    const batch = points.slice(i, i + QDRANT_UPSERT_BATCH_SIZE);
    await client.upsert(collectionName, { wait: true, points: batch });
  }
  log.debug("Upserted {count} points into Qdrant {collection}", {
    count: points.length,
    collection: collectionName,
  });
}
