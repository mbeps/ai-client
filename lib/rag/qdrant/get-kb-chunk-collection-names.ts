import type { QdrantClient } from "@qdrant/js-client-rest";

/** Lists knowledge base chunk collections. */
export async function getKbChunkCollectionNames(
  client: QdrantClient,
): Promise<string[]> {
  const collectionsRes = await client.getCollections();
  return collectionsRes.collections
    .map((col) => col.name)
    .filter((name) => name.startsWith("kb_chunks_"));
}
