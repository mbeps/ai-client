import type { ChatForkNode } from "@/types/chat/chat-fork";

/**
 * Recursive tree representation of a chat within a fork lineage graph.
 */
export interface ForkTreeNode extends ChatForkNode {
  children: ForkTreeNode[];
}

function compareNodes(a: ChatForkNode, b: ChatForkNode): number {
  const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
  if (timeDiff !== 0) return timeDiff;
  return a.id.localeCompare(b.id);
}

/**
 * Builds a deterministic, cycle-safe forest of fork trees from flat lineage nodes.
 * Nodes whose parent is null or missing from the set are promoted to roots.
 *
 * @param nodes - Flat list of chats sharing a fork group
 * @returns Root ForkTreeNode entries ordered by creation time then ID
 */
export function buildForkTree(nodes: ChatForkNode[]): ForkTreeNode[] {
  if (nodes.length === 0) return [];

  const sorted = [...nodes].sort(compareNodes);
  const byId = new Map<string, ForkTreeNode>();
  for (const node of sorted) {
    byId.set(node.id, { ...node, children: [] });
  }

  const roots: ForkTreeNode[] = [];
  for (const node of sorted) {
    const current = byId.get(node.id) as ForkTreeNode;
    const parent =
      node.forkedFromChatId && node.forkedFromChatId !== node.id
        ? byId.get(node.forkedFromChatId)
        : undefined;
    if (parent) {
      parent.children.push(current);
    } else {
      roots.push(current);
    }
  }

  const visited = new Set<string>();
  const markReachable = (node: ForkTreeNode): void => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    for (const child of node.children) {
      markReachable(child);
    }
  };

  for (const root of roots) {
    markReachable(root);
  }

  // Promote one node from any detached cycle so no chats are dropped.
  for (const node of sorted) {
    if (visited.has(node.id)) continue;
    const current = byId.get(node.id) as ForkTreeNode;
    roots.push(current);
    markReachable(current);
  }

  // Break any back-edges inside cycles so downstream renderers never loop.
  const safeVisited = new Set<string>();
  const pruneCycles = (node: ForkTreeNode): void => {
    safeVisited.add(node.id);
    node.children = node.children.filter((child) => {
      if (safeVisited.has(child.id)) return false;
      pruneCycles(child);
      return true;
    });
  };
  for (const root of roots) {
    pruneCycles(root);
  }

  return roots;
}

/**
 * Counts direct fork children grouped by the parent message they branched from.
 *
 * @param nodes - Flat list of chats in the fork group
 * @param parentChatId - ID of the parent chat whose messages are being counted
 * @returns Map of source messageId to direct fork count
 */
export function countForksByMessageId(
  nodes: ChatForkNode[],
  parentChatId: string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    if (node.forkedFromChatId !== parentChatId || !node.forkedFromMessageId) {
      continue;
    }
    counts.set(
      node.forkedFromMessageId,
      (counts.get(node.forkedFromMessageId) ?? 0) + 1,
    );
  }
  return counts;
}
