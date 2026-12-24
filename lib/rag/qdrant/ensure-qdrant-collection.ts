import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "rag", "qdrant"]);

import { getCollectionName } from "@/lib/rag/qdrant/get-collection-name";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";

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
  if (
    qdrantState.isDisabled() ||
    qdrantState.verifiedCollections.has(collectionName)
  ) {
    return collectionName;
  }

  const inflight = qdrantState.pendingCollectionEnsures.get(collectionName);
  if (inflight) {
    return inflight;
  }

  const ensurePromise = (async () => {
    const client = qdrantState.getClient();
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

    qdrantState.verifiedCollections.add(collectionName);
    return collectionName;
  })().finally(() => {
    qdrantState.pendingCollectionEnsures.delete(collectionName);
  });

  qdrantState.pendingCollectionEnsures.set(collectionName, ensurePromise);
  return ensurePromise;
}
