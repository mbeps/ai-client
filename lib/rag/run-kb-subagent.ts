import { generateText, isStepCount, type LanguageModel } from "ai";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";
import { filterOwnedKbIds } from "@/lib/knowledgebases/filter-owned-kb-ids";
import { getLogger } from "@/lib/logger";
import {
  type ExploreKbGraphResult,
  exploreKbGraph,
  type KbGraphDocumentNode,
} from "@/lib/rag/explore-kb-graph";
import { hybridSearch } from "@/lib/rag/hybrid-search";
import {
  buildKbSubagentTools,
  type KbSubagentCitationInput,
  type KbSubagentRelatedDoc,
} from "@/lib/rag/kb-subagent-tools";

const log = getLogger(["app", "rag", "subagent"]);

const KB_SUBAGENT_HYBRID_PROMPT =
  "You are an isolated Knowledge Base Research Subagent. " +
  "Your task is to answer the user's inquiry accurately, concisely, and exclusively using facts from the attached knowledge base. " +
  "You have access to tools: 'explore_kb_graph' to inspect document relationships, 'search_kb_chunks' to search specific chunks, and 'read_kb_document' to read document sections. " +
  "If the provided catalog and initial hits already answer the question, formulate a clear, direct answer immediately. " +
  "Synthesize your final findings clearly without inventing facts.";

const KB_SUBAGENT_FILE_READ_PROMPT =
  "You are an isolated Knowledge Base Research Subagent operating in file-read mode. " +
  "Your task is to answer the user's inquiry accurately, concisely, and exclusively using facts from the attached knowledge base. " +
  "You have access to tools: 'explore_kb_graph' to inspect document catalogs and relationships, and 'read_kb_document' to read document sections using TOC outlines and chunk ranges. " +
  "Navigate the catalog, inspect document outlines, and read relevant sections before formulating your answer without inventing facts.";

/**
 * Parameters for executing the isolated Knowledge Base subagent.
 *
 * @author Maruf Bepary
 */
export interface RunKbSubagentParams {
  /** User's natural language search query. */
  query: string;
  /** List of knowledge base IDs attached to the conversation. */
  targetKbIds: string[];
  /** Authenticated user identifier for credential and provider lookup. */
  userId: string;
  /** Language model instance to drive the internal subagent tool loop (e.g. worker model or orchestrator fallback). */
  model?: LanguageModel;
  /** Total token context window of the executing model for budget guarding (defaults to 16,384). */
  contextWindow?: number;
  /** Optional cancellation signal to terminate subagent execution. */
  abortSignal?: AbortSignal;
}

/**
 * Result returned by the Knowledge Base reader subagent.
 *
 * @author Maruf Bepary
 */
export interface RunKbSubagentResult {
  /** Synthesized answer formulated by the isolated subagent from retrieved facts. */
  answer?: string;
  /** Normalized citations preserved for UI citation pills and preview components. */
  results: Array<{
    /** Extracted textual excerpt or chunk content. */
    content: string;
    /** Relative relevance score (from RRF or vector similarity). */
    relevanceScore: number;
    /** Unique document UUID. */
    documentId: string;
    /** Original filename of the document. */
    documentName: string;
    /** Knowledge base UUID where the document resides. */
    kbId?: string;
    /** Knowledge base human-readable name. */
    kbName?: string;
  }>;
  /** Discovered relationship edges relevant to the synthesized response. */
  relatedDocuments?: Array<{
    /** Source document display name. */
    sourceDocName: string;
    /** Target document display name. */
    targetDocName: string;
    /** Directed semantic relationship (e.g., references, supersedes, supplements, contradicts, depicts). */
    relationType: string;
    /** Grounding reason for the semantic relationship. */
    reason: string;
  }>;
}

interface InitialKbHit {
  documentId: string;
  documentName: string;
  s3Key: string;
  score?: number;
  relevanceScore?: number;
  content: string;
  kbId?: string;
  kbName?: string;
}

function buildKbSubagentPrompt(
  query: string,
  initialHits: InitialKbHit[],
  graph: ExploreKbGraphResult,
): string {
  const catalogSummary = graph.documents
    .slice(0, 15)
    .map(
      (d) =>
        `- [${d.id}] "${d.name}" (${d.documentType}, ${d.chunkCount} chunks): ${d.summary}`,
    )
    .join("\n");

  const relationSummary = graph.relations
    .slice(0, 15)
    .map(
      (r) =>
        `- "${r.sourceDocName}" ${r.relationType} "${r.targetDocName}" (${r.reason})`,
    )
    .join("\n");

  const hitSummary = initialHits
    .slice(0, 5)
    .map(
      (h, i) =>
        `[Hit ${i + 1}] Source: "${h.documentName}" (Score: ${Number(h.score ?? 1).toFixed(2)})\n${h.content}`,
    )
    .join("\n\n");

  return (
    `USER QUERY:\n${query}\n\n` +
    `TIER 1 DOCUMENT CATALOG:\n${catalogSummary || "None available."}\n\n` +
    `DOCUMENT RELATIONSHIPS:\n${relationSummary || "None available."}\n\n` +
    `INITIAL RETRIEVAL HITS:\n${hitSummary || "None available."}\n\n` +
    "Instructions: Use the initial hits or call tools if you need more details. Answer the query thoroughly."
  );
}

async function prefetchKbContext(
  isFileReadMode: boolean,
  kbTarget: string | string[],
  targetKbIds: string[],
  query: string,
  userId: string,
  abortSignal?: AbortSignal,
): Promise<{
  initialHits: InitialKbHit[];
  initialGraph: ExploreKbGraphResult;
}> {
  const safeExplore = (exploreQuery?: string, padWithCatalog?: boolean) =>
    exploreKbGraph({
      kbIds: targetKbIds,
      userId,
      ...(exploreQuery ? { query: exploreQuery } : {}),
      ...(padWithCatalog ? { padWithCatalog: true } : {}),
    }).catch((err) => {
      log.warn("exploreKbGraph failed during KB subagent prefetch: {err}", {
        err: String(err),
      });
      return { documents: [], relations: [] };
    });

  if (isFileReadMode) {
    const trimmedQuery = query.trim();
    const initialGraph = await safeExplore(
      trimmedQuery || undefined,
      Boolean(trimmedQuery),
    );
    return {
      initialHits: [],
      initialGraph,
    };
  }

  const [initialHits, initialGraph] = await Promise.all([
    hybridSearch(kbTarget, query, userId, 5, undefined, abortSignal),
    safeExplore(),
  ]);

  return { initialHits, initialGraph };
}

/**
 * Executes an isolated Knowledge Base reader subagent to retrieve, traverse,
 * and synthesize answers from multiple documents while protecting the orchestrator context.
 *
 * @param params - Search query, target KB IDs, user ID, language model, and optional context window
 * @returns Synthesized answer, collected citations, and discovered document relationships
 * @author Maruf Bepary
 */
export async function runKbSubagent(
  params: RunKbSubagentParams,
): Promise<RunKbSubagentResult> {
  const { query, targetKbIds, userId, model, contextWindow, abortSignal } =
    params;

  const isFileReadMode = env.RAG_MODE === "file_read";
  const ownedKbIds = await filterOwnedKbIds(userId, targetKbIds);
  if (ownedKbIds.length === 0) {
    return {
      results: [],
      relatedDocuments: [],
    };
  }
  const effectiveKbIds = ownedKbIds;

  const kbTarget =
    effectiveKbIds.length === 1 ? effectiveKbIds[0] : effectiveKbIds;

  const { initialHits, initialGraph } = await prefetchKbContext(
    isFileReadMode,
    kbTarget,
    effectiveKbIds,
    query,
    userId,
    abortSignal,
  );

  const collectedCitations = new Map<
    string,
    {
      content: string;
      relevanceScore: number;
      documentId: string;
      documentName: string;
      kbId?: string;
      kbName?: string;
    }
  >();

  const addCitation = (hit: KbSubagentCitationInput) => {
    const key = `${hit.documentId}:${hit.content.trim().slice(0, 100)}`;
    if (!collectedCitations.has(key)) {
      collectedCitations.set(key, {
        content: hit.content,
        relevanceScore: hit.relevanceScore ?? hit.score ?? 1.0,
        documentId: hit.documentId,
        documentName: hit.documentName,
        ...(hit.kbId ? { kbId: hit.kbId } : {}),
        ...(hit.kbName ? { kbName: hit.kbName } : {}),
      });
    }
  };

  for (const hit of initialHits) {
    addCitation(hit);
  }

  const relatedDocMap = new Map<string, KbSubagentRelatedDoc>();

  for (const rel of initialGraph.relations) {
    const key = `${rel.sourceDocId}:${rel.targetDocId}:${rel.relationType}`;
    relatedDocMap.set(key, rel);
  }

  if (
    !model ||
    (initialHits.length === 0 && initialGraph.documents.length === 0)
  ) {
    return {
      results: Array.from(collectedCitations.values()),
      relatedDocuments: Array.from(relatedDocMap.values()),
    };
  }

  const docNodeMap = new Map<string, KbGraphDocumentNode>(
    initialGraph.documents.map((d) => [d.id, d]),
  );

  const internalTools = buildKbSubagentTools({
    userId,
    effectiveKbIds,
    kbTarget,
    isFileReadMode,
    contextWindow,
    abortSignal,
    docNodeMap,
    relatedDocMap,
    addCitation,
  });

  try {
    const result = await generateText({
      model,
      instructions: isFileReadMode
        ? KB_SUBAGENT_FILE_READ_PROMPT
        : KB_SUBAGENT_HYBRID_PROMPT,
      prompt: buildKbSubagentPrompt(query, initialHits, initialGraph),
      tools: internalTools,
      stopWhen: isStepCount(4),
      timeout: RAG_CONFIG.LLM_TIMEOUT,
      abortSignal,
    });

    return {
      ...(result.text?.trim() ? { answer: result.text.trim() } : {}),
      results: Array.from(collectedCitations.values()),
      relatedDocuments: Array.from(relatedDocMap.values()),
    };
  } catch (err) {
    if (
      abortSignal?.aborted ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw err;
    }
    log.warn(
      "KB subagent generateText failed, falling back to collected hits: {err}",
      { err: String(err) },
    );
    return {
      results: Array.from(collectedCitations.values()),
      relatedDocuments: Array.from(relatedDocMap.values()),
    };
  }
}
