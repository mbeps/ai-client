import { deletePointsByFilter } from "@/lib/rag/qdrant/delete-points-by-filter";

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
