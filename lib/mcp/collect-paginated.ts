import { MCP_SETTINGS } from "@/config/mcp";

/**
 * Collects paginated MCP results up to `MAX_DISCOVERY_PAGES` and
 * `MAX_MCP_ITEMS_PER_SERVER`, breaking cleanly on repeated cursors.
 *
 * @param fetchPage - Fetches one page given an optional pagination cursor.
 * @param mapItem - Transforms each raw item into the collected result shape.
 * @returns Bounded array of mapped items across fetched pages.
 */
export async function collectPaginated<TRaw, TMapped>(
  fetchPage: (
    cursor?: string,
  ) => Promise<{ items: TRaw[]; nextCursor?: string }>,
  mapItem: (item: TRaw) => TMapped,
): Promise<TMapped[]> {
  const collected: TMapped[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();
  let page = 0;

  do {
    if (cursor) {
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
    }
    if (++page > MCP_SETTINGS.MAX_DISCOVERY_PAGES) break;

    const { items, nextCursor } = await fetchPage(cursor);
    const remaining = MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER - collected.length;

    for (const item of items.slice(0, remaining)) {
      collected.push(mapItem(item));
    }
    if (collected.length >= MCP_SETTINGS.MAX_MCP_ITEMS_PER_SERVER) break;

    cursor = nextCursor;
  } while (cursor);

  return collected;
}
