import { and, eq, inArray, sql } from "drizzle-orm";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { isRateLimitError } from "@/lib/error/is-rate-limit-error";
import { KnowledgebaseNotReadyError } from "@/lib/error/knowledgebase-not-ready-error";
import { normalizeRateLimitMessage } from "@/lib/error/normalize-rate-limit-message";
import { RateLimitError } from "@/lib/error/rate-limit-error";
import { getLogger } from "@/lib/logger";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { applyRRF } from "@/lib/rag/apply-rrf";
import { embedQuery } from "@/lib/rag/embed-query";
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
import { searchKeywordChunks } from "@/lib/rag/qdrant/search-keyword-chunks";
import { searchSemanticVectors } from "@/lib/rag/qdrant/search-semantic-vectors";
import { checkRateLimit } from "@/lib/rate-limit";
import type { ChunkResult, ScoredChunk } from "@/types/rag/chunk-result";

const log = getLogger(["app", "rag", "search"]);

const SHARED_KB_RATE_LIMIT_PER_MINUTE = 30;

/**
 * Performs hybrid retrieval over one or more knowledge bases using vector + full-text search in Qdrant.
 * Validates all knowledge bases are ready, embeds the query once, runs parallel semantic and keyword queries,
 * combines results using Reciprocal Rank Fusion (RRF), and returns top K chunks.
 *
 * Can optionally be scoped to a specific subset of document IDs, allowing subagent retrieval tools
 * to target individual documents discovered through graph traversal.
 * Normalizes rate limit errors to user-friendly messages.
 *
 * @param kbIdOrIds - Knowledge base ID or array of IDs to search
 * @param query - User search query
 * @param userId - Authenticated user ID (for embedding provider resolution)
 * @param topK - Number of results to return (default: 5)
 * @param documentIds - Optional document IDs to scope chunk retrieval
 * @returns Top K ranked chunks by relevance with normalized reciprocal rank fusion scores
 * @throws {KnowledgebaseNotReadyError} When any requested KB indexing is not complete
 * @throws {RateLimitError} When embedding provider rate limits the request
 * @see {@link lib/rag/chunk-text.ts} for chunking strategy
 * @see {@link lib/rag/embed-query.ts} for query embedding
 * @author Maruf Bepary
 */
export async function hybridSearch(
  kbIdOrIds: string | string[],
  query: string,
  userId: string,
  topK = env.RAG_TOP_K,
  documentIds?: string[],
  abortSignal?: AbortSignal,
  trustedConfigKbIds?: readonly string[],
): Promise<ChunkResult[]> {
  if (topK <= 0) {
    return [];
  }

  const normalizedQuery = query.trim();

  if (!normalizedQuery) {
    return [];
  }

  const rawKbIds = Array.isArray(kbIdOrIds) ? kbIdOrIds : [kbIdOrIds];
  const kbIds = [...new Set(rawKbIds.filter(Boolean))];

  if (kbIds.length === 0) {
    return [];
  }

  const accessFilter =
    trustedConfigKbIds && trustedConfigKbIds.length > 0
      ? sql`(${accessibleWhere("knowledgebase", userId, "use")} or ${inArray(knowledgebase.id, [...trustedConfigKbIds])})`
      : accessibleWhere("knowledgebase", userId, "use");

  // 1. Check if all requested KBs are accessible ("use" or trusted config) and ready
  const kbs = await db
    .select({
      id: knowledgebase.id,
      userId: knowledgebase.userId,
      indexStatus: knowledgebase.indexStatus,
    })
    .from(knowledgebase)
    .where(and(inArray(knowledgebase.id, kbIds), accessFilter));

  if (kbs.length !== kbIds.length) {
    throw new Error("Knowledge base not found");
  }

  for (const kb of kbs) {
    if (kb.indexStatus !== "ready") {
      throw new KnowledgebaseNotReadyError(kb.id, kb.indexStatus);
    }
  }

  // 2. Group KBs by owner so each owner's vectors are queried with that owner's embedding model.
  const kbsByOwner = new Map<string, string[]>();
  for (const kb of kbs) {
    const ownerKbIds = kbsByOwner.get(kb.userId);
    if (ownerKbIds) {
      ownerKbIds.push(kb.id);
    } else {
      kbsByOwner.set(kb.userId, [kb.id]);
    }
  }

  const groupResults = await Promise.all(
    [...kbsByOwner.entries()].map(async ([ownerId, groupKbIds]) => {
      if (ownerId !== userId) {
        const { allowed, retryAfterSeconds } = checkRateLimit(
          `kb-shared:${userId}`,
          SHARED_KB_RATE_LIMIT_PER_MINUTE,
        );
        if (!allowed) {
          throw new RateLimitError(
            `Too many shared knowledge base searches. Retry in ${retryAfterSeconds}s.`,
          );
        }
      }

      let embedding: number[];
      try {
        embedding = abortSignal
          ? await embedQuery(normalizedQuery, ownerId, abortSignal)
          : await embedQuery(normalizedQuery, ownerId);
      } catch (err) {
        if (isRateLimitError(err)) {
          throw new RateLimitError(normalizeRateLimitMessage(err));
        }
        throw err;
      }

      const [groupVectorRows, groupFtsRows] = await Promise.all([
        searchSemanticVectors(
          embedding.length,
          embedding,
          groupKbIds,
          RAG_CONFIG.SEARCH_CANDIDATE_LIMIT,
          ...(documentIds ? [documentIds] : []),
        ).catch((err) => {
          log.error("Semantic vector query failed: {error}", {
            error: err instanceof Error ? err.message : String(err),
            kbIds: groupKbIds,
          });
          return [] as ScoredChunk[];
        }),
        searchKeywordChunks(
          embedding.length,
          normalizedQuery,
          groupKbIds,
          RAG_CONFIG.SEARCH_CANDIDATE_LIMIT,
          ...(documentIds ? [documentIds] : []),
        ).catch((err) => {
          log.error("Keyword query failed: {error}", {
            error: err instanceof Error ? err.message : String(err),
            kbIds: groupKbIds,
          });
          return [] as ScoredChunk[];
        }),
      ]);

      return { vectorRows: groupVectorRows, ftsRows: groupFtsRows };
    }),
  );

  const vectorRows = groupResults.flatMap((g) => g.vectorRows);
  const ftsRows = groupResults.flatMap((g) => g.ftsRows);

  const candidateDocIds = [
    ...new Set(
      [...vectorRows, ...ftsRows]
        .map((row) => row.documentId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  let activeVectorRows = vectorRows;
  let activeFtsRows = ftsRows;

  if (candidateDocIds.length > 0) {
    const existingDocs = await db
      .select({ id: kbDocument.id })
      .from(kbDocument)
      .where(
        and(
          inArray(kbDocument.id, candidateDocIds),
          inArray(kbDocument.kbId, kbIds),
          eq(kbDocument.status, "ready"),
        ),
      );
    const existingDocIds = new Set(existingDocs.map((d) => d.id));
    const staleDocIds = candidateDocIds.filter((id) => !existingDocIds.has(id));

    if (staleDocIds.length > 0) {
      activeVectorRows = vectorRows.filter((r) =>
        existingDocIds.has(r.documentId),
      );
      activeFtsRows = ftsRows.filter((r) => existingDocIds.has(r.documentId));
      // Best-effort cleanup of stale Qdrant points left behind by file_read deletions.
      void Promise.all(
        staleDocIds.map((staleDocId) => deletePointsByDocumentId(staleDocId)),
      ).catch((err) => {
        log.warn("Failed to clean up stale Qdrant points: {error}", {
          error: err instanceof Error ? err.message : String(err),
          staleDocIds,
        });
      });
    }
  }

  return applyRRF(activeVectorRows, activeFtsRows, topK);
}
