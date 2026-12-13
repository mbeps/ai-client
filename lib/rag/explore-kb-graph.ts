import { and, eq, inArray } from "drizzle-orm";
import { RAG_CONFIG } from "@/config/rag";
import { db } from "@/drizzle/db";
import { kbDocumentRelation } from "@/drizzle/schemas/kb-document-relation-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import type { KbTocEntry } from "@/types/knowledgebase/kb-document-row";

/**
 * Parameters for exploring the Knowledge Base document relationship graph.
 *
 * @author Maruf Bepary
 */
export interface ExploreKbGraphParams {
  /** Target knowledge base IDs to scope graph exploration. */
  kbIds: string[];
  /** Optional authenticated user ID to scope document queries by tenant ownership. */
  userId?: string;
  /** Optional case-insensitive search keyword to match on title, summary, documentType, or keyEntities. */
  query?: string;
  /** Optional start document ID for undirected BFS neighborhood traversal. */
  startDocId?: string;
  /** Hop depth for BFS traversal (clamped between 1 and 3, defaults to 1). */
  depth?: number;
  /** When true with `query`, pads remaining slots up to MAX_GRAPH_DOCS from the catalog in memory. */
  padWithCatalog?: boolean;
}

/**
 * Document node representation returned by exploreKbGraph.
 *
 * @author Maruf Bepary
 */
export interface KbGraphDocumentNode {
  /** Document unique identifier. */
  id: string;
  /** Original document filename. */
  name: string;
  /** Document classification (e.g., technical_spec, manual, report, policy, reference, general). */
  documentType: string;
  /** High-density abstractive summary generated at ingestion time. */
  summary: string;
  /** Key domain entities extracted from the document. */
  keyEntities: string[];
  /** Total number of embedded chunk points stored in Qdrant. */
  chunkCount: number;
  /** Total estimated token count of the document. */
  tokenCount: number;
  /** Chunk-indexed structural table of contents. */
  tableOfContents: KbTocEntry[];
}

/**
 * Relationship edge representation returned by exploreKbGraph.
 *
 * @author Maruf Bepary
 */
export interface KbGraphRelationEdge {
  /** Source document UUID. */
  sourceDocId: string;
  /** Source document display name. */
  sourceDocName: string;
  /** Target document UUID. */
  targetDocId: string;
  /** Target document display name. */
  targetDocName: string;
  /** Directed relationship semantic (references, supersedes, supplements, contradicts, depicts). */
  relationType: string;
  /** Explanation or justification for this semantic link. */
  reason: string;
}

/**
 * Result of exploring the Knowledge Base document graph.
 *
 * @author Maruf Bepary
 */
export interface ExploreKbGraphResult {
  /** Discovered or traversed document nodes within the scoped knowledge bases. */
  documents: KbGraphDocumentNode[];
  /** Interconnecting relationship edges between the returned document nodes. */
  relations: KbGraphRelationEdge[];
}

interface ProjectedKbDoc {
  id: string;
  name: string;
  documentType: string | null;
  summary: string | null;
  keyEntities: string[] | null;
  chunkCount: number | null;
  tokenCount: number | null;
  tableOfContents: KbTocEntry[] | null;
}

interface ProjectedKbRelation {
  sourceDocId: string;
  targetDocId: string;
  relationType: string;
  reason: string;
}

function mapDocumentNode(doc: ProjectedKbDoc): KbGraphDocumentNode {
  return {
    id: doc.id,
    name: doc.name,
    documentType: doc.documentType ?? "general",
    summary: doc.summary ?? "",
    keyEntities: doc.keyEntities ?? [],
    chunkCount: doc.chunkCount ?? 0,
    tokenCount: doc.tokenCount ?? 0,
    tableOfContents: doc.tableOfContents ?? [],
  };
}

function buildValidEdges(
  rawRelations: ProjectedKbRelation[],
  docMap: Map<string, ProjectedKbDoc>,
): KbGraphRelationEdge[] {
  const edges: KbGraphRelationEdge[] = [];
  for (const rel of rawRelations) {
    if (rel.sourceDocId === rel.targetDocId) continue;
    const sourceDoc = docMap.get(rel.sourceDocId);
    const targetDoc = docMap.get(rel.targetDocId);
    if (!sourceDoc || !targetDoc) continue;
    edges.push({
      sourceDocId: rel.sourceDocId,
      sourceDocName: sourceDoc.name,
      targetDocId: rel.targetDocId,
      targetDocName: targetDoc.name,
      relationType: rel.relationType,
      reason: rel.reason,
    });
  }
  return edges;
}

function buildGraphResult(
  docIds: Iterable<string>,
  docMap: Map<string, ProjectedKbDoc>,
  validEdges: KbGraphRelationEdge[],
): ExploreKbGraphResult {
  const selectedIds = new Set<string>();
  const documents: KbGraphDocumentNode[] = [];

  for (const id of docIds) {
    if (documents.length >= RAG_CONFIG.MAX_GRAPH_DOCS) break;
    const doc = docMap.get(id) as ProjectedKbDoc;
    selectedIds.add(id);
    documents.push(mapDocumentNode(doc));
  }

  const relations: KbGraphRelationEdge[] = [];
  for (const edge of validEdges) {
    if (relations.length >= RAG_CONFIG.MAX_GRAPH_RELATIONS) break;
    if (
      selectedIds.has(edge.sourceDocId) &&
      selectedIds.has(edge.targetDocId)
    ) {
      relations.push(edge);
    }
  }

  return { documents, relations };
}

function traverseNeighborhood(
  startDocId: string,
  depth: number,
  docMap: Map<string, ProjectedKbDoc>,
  validEdges: KbGraphRelationEdge[],
): ExploreKbGraphResult {
  if (!docMap.has(startDocId)) {
    return { documents: [], relations: [] };
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of validEdges) {
    const srcList = adjacency.get(edge.sourceDocId) ?? [];
    srcList.push(edge.targetDocId);
    adjacency.set(edge.sourceDocId, srcList);

    const dstList = adjacency.get(edge.targetDocId) ?? [];
    dstList.push(edge.sourceDocId);
    adjacency.set(edge.targetDocId, dstList);
  }

  const maxDepth = Math.min(Math.max(depth, 1), 3);
  const visitedDocIds = new Set<string>([startDocId]);
  const queue: Array<{ docId: string; currentDepth: number }> = [
    { docId: startDocId, currentDepth: 0 },
  ];

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current.currentDepth >= maxDepth) continue;
    if (visitedDocIds.size >= RAG_CONFIG.MAX_GRAPH_DOCS) break;

    for (const neighborId of adjacency.get(current.docId) ?? []) {
      if (visitedDocIds.has(neighborId)) continue;
      visitedDocIds.add(neighborId);
      if (visitedDocIds.size >= RAG_CONFIG.MAX_GRAPH_DOCS) break;
      queue.push({
        docId: neighborId,
        currentDepth: current.currentDepth + 1,
      });
    }
  }

  return buildGraphResult(visitedDocIds, docMap, validEdges);
}

function matchesDocumentQuery(doc: ProjectedKbDoc, q: string): boolean {
  if (doc.name.toLowerCase().includes(q)) return true;
  if ((doc.summary ?? "").toLowerCase().includes(q)) return true;
  if ((doc.documentType ?? "").toLowerCase().includes(q)) return true;
  return (doc.keyEntities ?? []).some((e) => e.toLowerCase().includes(q));
}

function searchGraphByQuery(
  query: string,
  rawDocs: ProjectedKbDoc[],
  docMap: Map<string, ProjectedKbDoc>,
  validEdges: KbGraphRelationEdge[],
  padWithCatalog: boolean,
): ExploreKbGraphResult {
  const q = query.trim().toLowerCase();
  const matchedDocIds = new Set<string>();

  for (const doc of rawDocs) {
    if (matchesDocumentQuery(doc, q)) {
      matchedDocIds.add(doc.id);
    }
  }

  const finalDocIds = new Set<string>(matchedDocIds);
  for (const edge of validEdges) {
    if (
      matchedDocIds.has(edge.sourceDocId) ||
      matchedDocIds.has(edge.targetDocId)
    ) {
      finalDocIds.add(edge.sourceDocId);
      finalDocIds.add(edge.targetDocId);
    }
  }

  if (padWithCatalog) {
    for (const doc of rawDocs) {
      if (finalDocIds.size >= RAG_CONFIG.MAX_GRAPH_DOCS) break;
      finalDocIds.add(doc.id);
    }
  }

  return buildGraphResult(finalDocIds, docMap, validEdges);
}

/**
 * Traverses or queries the Knowledge Base document relationship graph.
 * Supports undirected BFS neighborhood traversal from a start document,
 * keyword-based seed document search with 1-hop expansion, or catalog overview.
 *
 * @param params - Target knowledge base IDs, search query, starting document, and hop depth
 * @returns Object containing matched document nodes and interconnecting relationship edges
 * @author Maruf Bepary
 */
export async function exploreKbGraph(
  params: ExploreKbGraphParams,
): Promise<ExploreKbGraphResult> {
  const {
    kbIds,
    userId,
    query,
    startDocId,
    depth = 1,
    padWithCatalog = false,
  } = params;

  if (kbIds.length === 0) {
    return { documents: [], relations: [] };
  }

  const [rawDocs, rawRelations] = await Promise.all([
    db
      .select({
        id: kbDocument.id,
        name: kbDocument.name,
        documentType: kbDocument.documentType,
        summary: kbDocument.summary,
        keyEntities: kbDocument.keyEntities,
        chunkCount: kbDocument.chunkCount,
        tokenCount: kbDocument.tokenCount,
        tableOfContents: kbDocument.tableOfContents,
      })
      .from(kbDocument)
      .where(
        and(
          inArray(kbDocument.kbId, kbIds),
          eq(kbDocument.status, "ready"),
          ...(userId ? [eq(kbDocument.userId, userId)] : []),
        ),
      ),
    db
      .select({
        sourceDocId: kbDocumentRelation.sourceDocId,
        targetDocId: kbDocumentRelation.targetDocId,
        relationType: kbDocumentRelation.relationType,
        reason: kbDocumentRelation.reason,
      })
      .from(kbDocumentRelation)
      .where(inArray(kbDocumentRelation.kbId, kbIds)),
  ]);

  const docMap = new Map<string, ProjectedKbDoc>(
    rawDocs.map((doc) => [doc.id, doc]),
  );
  const validEdges = buildValidEdges(rawRelations, docMap);

  if (startDocId) {
    return traverseNeighborhood(startDocId, depth, docMap, validEdges);
  }

  if (query && query.trim().length > 0) {
    return searchGraphByQuery(
      query,
      rawDocs,
      docMap,
      validEdges,
      padWithCatalog,
    );
  }

  return buildGraphResult(
    rawDocs.map((d) => d.id),
    docMap,
    validEdges,
  );
}
