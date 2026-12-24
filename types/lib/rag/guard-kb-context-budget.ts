import type { KbTocEntry } from "@/types/knowledgebase/kb-document-row";

/**
 * Parameters for evaluating whether reading a document or slice fits within model context budget.
 * Used by internal tools (such as `read_kb_document` within `runKbSubagent`) to prevent
 * blowing out the context window when reading large documents.
 *
 * @author Maruf Bepary
 */
export interface GuardKbContextBudgetParams {
  /** Target document metrics and structural table of contents. */
  targetDoc: {
    tokenCount: number;
    chunkCount: number;
    tableOfContents: KbTocEntry[];
  };
  /** Total context window of the executing chat model in tokens (defaults to 16,384). */
  modelContextWindow?: number;
  /** Estimated tokens already consumed in the subagent's conversation history. */
  usedTokens: number;
  /** Optional 0-based chunk start index for sliced range reads. */
  chunkStartIndex?: number;
  /** Optional 0-based chunk end index (inclusive) for sliced range reads. */
  chunkEndIndex?: number;
}

/**
 * Result of the context budget guard check.
 *
 * @author Maruf Bepary
 */
export interface GuardKbContextBudgetResult {
  /** Whether the full document or requested slice can be safely read within budget. */
  safeToRead: boolean;
  /** Estimated tokens required to read the requested document or slice. */
  estimatedSliceTokens: number;
  /** Remaining usable token budget after reserving a 25% safety margin and accounting for used tokens. */
  usableBudget: number;
  /** Structural table of contents provided as an outline fallback when safeToRead is false. */
  outlineFallback?: KbTocEntry[];
}
