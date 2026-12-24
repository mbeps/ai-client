import type { ChatForkNode } from "@/types/chat/chat-fork";

/**
 * Recursive tree representation of a chat within a fork lineage graph.
 */
export interface ForkTreeNode extends ChatForkNode {
  children: ForkTreeNode[];
}
