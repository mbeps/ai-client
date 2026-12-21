/**
 * Lightweight node representing a chat within a fork lineage tree.
 */
export interface ChatForkNode {
  id: string;
  title: string;
  projectId: string | null;
  agentId: string | null;
  forkedFromChatId: string | null;
  forkedFromMessageId: string | null;
  forkGroupId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
