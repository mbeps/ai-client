import { deletePointsByFilter } from "@/lib/rag/qdrant/delete-points-by-filter";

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
