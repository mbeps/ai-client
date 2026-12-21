/**
 * Derives the collection name for a given embedding vector dimensionality.
 *
 * @param dimensions Vector dimensionality (e.g. 1024, 1536, 2048)
 * @returns Partitioned collection name
 */
export function getCollectionName(dimensions: number): string {
  return `kb_chunks_${dimensions}`;
}
