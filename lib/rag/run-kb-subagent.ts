import { generateText, isStepCount } from "ai";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";
import { AppException } from "@/lib/error/app-exception";
import { filterAccessibleKbIds } from "@/lib/knowledgebase/filter-accessible-kb-ids";
import { getLogger } from "@/lib/logger";
import { exploreKbGraph } from "@/lib/rag/explore-kb-graph";
import { hybridSearch } from "@/lib/rag/hybrid-search";
import { buildKbSubagentTools } from "@/lib/rag/kb-subagent-tools";
import type {
  ExploreKbGraphResult,
  KbGraphDocumentNode,
} from "@/types/lib/rag/explore-kb-graph";
import type {
  KbSubagentCitationInput,
  KbSubagentRelatedDoc,
} from "@/types/lib/rag/kb-subagent-tools";
import type {
  RunKbSubagentParams,
  RunKbSubagentResult,
} from "@/types/lib/rag/run-kb-subagent";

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

/** Initial retrieval hit prefetched before launching the KB subagent loop. */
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

/** Formats the initial KB catalog, relationships, and retrieval hits into the subagent user prompt. */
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

/** Prefetches the initial KB graph and semantic hits in parallel for the target knowledge bases. */
async function prefetchKbContext(
  isFileReadMode: boolean,
  kbTarget: string | string[],
  targetKbIds: string[],
  query: string,
  userId: string,
  abortSignal?: AbortSignal,
  trustedConfigKbIds?: readonly string[],
): Promise<{
  initialHits: InitialKbHit[];
  initialGraph: ExploreKbGraphResult;
}> {
  // targetKbIds are pre-authorized via filterAccessibleKbIds, so omit userId
  // to avoid filtering out shared KB documents owned by the KB owner.
  const safeExplore = (exploreQuery?: string, padWithCatalog?: boolean) =>
    exploreKbGraph({
      kbIds: targetKbIds,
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

  const [retrieval, initialGraph] = await Promise.all([
    hybridSearch(
      kbTarget,
      query,
      userId,
      5,
      undefined,
      abortSignal,
      trustedConfigKbIds,
    ),
    safeExplore(),
  ]);

  if (!retrieval.ok) throw new AppException(retrieval.error);
  return { initialHits: retrieval.value.hits, initialGraph };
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
  const {
    query,
    targetKbIds,
    userId,
    model,
    contextWindow,
    abortSignal,
    trustedConfigKbIds,
  } = params;

  const isFileReadMode = env.RAG_MODE === "file_read";
  const effectiveKbIds = await filterAccessibleKbIds(
    userId,
    targetKbIds,
    trustedConfigKbIds,
  );
  if (effectiveKbIds.length === 0) {
    return {
      results: [],
      relatedDocuments: [],
    };
  }

  const kbTarget =
    effectiveKbIds.length === 1 ? effectiveKbIds[0] : effectiveKbIds;

  const { initialHits, initialGraph } = await prefetchKbContext(
    isFileReadMode,
    kbTarget,
    effectiveKbIds,
    query,
    userId,
    abortSignal,
    trustedConfigKbIds,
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
    trustedConfigKbIds,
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
      readerFailed: true,
      results: Array.from(collectedCitations.values()),
      relatedDocuments: Array.from(relatedDocMap.values()),
    };
  }
}
