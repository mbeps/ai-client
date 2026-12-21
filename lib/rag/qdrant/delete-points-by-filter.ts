import { getKbChunkCollectionNames } from "@/lib/rag/qdrant/get-kb-chunk-collection-names";
import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";

/** Deletes matching points across chunk collections. */
export async function deletePointsByFilter(
  filter: Record<string, unknown>,
): Promise<void> {
  if (qdrantState.isDisabled()) return;

  const client = qdrantState.getClient();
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
