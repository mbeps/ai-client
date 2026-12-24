/**
 * Reconstructs the linear conversation thread from a leaf node back to the root.
 * Walks the parentId chain upward, prepending each ancestor message, to produce
 * the ordered sequence representing the currently active branch.
 *
 * @param messages - Flat record of all messages in the chat, keyed by ID.
 * @param leafId - ID of the leaf (deepest selected) message in the active branch.
 * @returns Ordered array of messages from root to the specified leaf.
 */
export function reconstructThread<T extends { parentId?: string | null }>(
  messages: Record<string, T | undefined>,
  leafId: string,
): T[] {
  const thread: T[] = [];
  const visited = new Set<string>();
  let curr: string | null | undefined = leafId;
  while (curr) {
    if (visited.has(curr)) break;
    const node: T | undefined = messages[curr];
    if (!node) break;
    visited.add(curr);
    thread.unshift(node);
    curr = node.parentId;
  }
  return thread;
}
