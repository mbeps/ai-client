import type { KbGraphDocumentNode } from "@/types/lib/rag/explore-kb-graph";

/** Citation hit recorded by a knowledge base subagent tool call. */
export interface KbSubagentCitationInput {
  content: string;
  score?: number;
  relevanceScore?: number;
  documentId: string;
  documentName: string;
  kbId?: string;
  kbName?: string;
}

/** Related document edge discovered during knowledge base graph traversal. */
export interface KbSubagentRelatedDoc {
  sourceDocName: string;
  targetDocName: string;
  relationType: string;
  reason: string;
}

/** Shared execution context passed to knowledge base subagent tool builders. */
export interface KbSubagentToolsContext {
  userId: string;
  effectiveKbIds: string[];
  kbTarget: string | string[];
  isFileReadMode: boolean;
  contextWindow?: number;
  abortSignal?: AbortSignal;
  trustedConfigKbIds?: readonly string[];
  docNodeMap: Map<string, KbGraphDocumentNode>;
  relatedDocMap: Map<string, KbSubagentRelatedDoc>;
  addCitation: (hit: KbSubagentCitationInput) => void;
}
