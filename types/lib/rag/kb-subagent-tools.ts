import type { KbGraphDocumentNode } from "@/types/lib/rag/explore-kb-graph";

export interface KbSubagentCitationInput {
  content: string;
  score?: number;
  relevanceScore?: number;
  documentId: string;
  documentName: string;
  kbId?: string;
  kbName?: string;
}

export interface KbSubagentRelatedDoc {
  sourceDocName: string;
  targetDocName: string;
  relationType: string;
  reason: string;
}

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
