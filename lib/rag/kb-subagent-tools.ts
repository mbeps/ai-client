import { type ToolSet, tool } from "ai";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { exploreKbGraph } from "@/lib/rag/explore-kb-graph";
import {
  buildDeterministicToc,
  buildWindowToc,
} from "@/lib/rag/extract-document-metadata";
import { guardKbContextBudget } from "@/lib/rag/guard-kb-context-budget";
import { hybridSearch } from "@/lib/rag/hybrid-search";
import { getDocumentChunksByRange } from "@/lib/rag/qdrant/get-document-chunks-by-range";
import { readS3DocumentChunksByRange } from "@/lib/rag/read-s3-document-chunks";
import type { KbTocEntry } from "@/types/knowledgebase/kb-document-row";
import type { KbGraphDocumentNode } from "@/types/lib/rag/explore-kb-graph";
import type { KbSubagentToolsContext } from "@/types/lib/rag/kb-subagent-tools";
import type { ScoredChunk } from "@/types/rag/chunk-result";

/** Cached S3 location and MIME metadata for a knowledge base document. */
interface DocumentS3Meta {
  mimeType: string;
  s3Key: string;
  kbId: string;
}

/** Per-invocation mutable state shared across KB subagent tool calls. */
interface ToolState {
  usedTokens: number;
  s3ChunkCache: Map<string, string[]>;
  s3InFlightCache: Map<string, Promise<string[]>>;
  s3MetaCache: Map<string, DocumentS3Meta>;
}

/** Loads a `"ready"` document record scoped to `effectiveKbIds`, or returns `null`. */
async function fetchReadyDocRecord(
  documentId: string,
  effectiveKbIds: string[],
) {
  const [foundDoc] = await db
    .select()
    .from(kbDocument)
    .where(
      and(
        eq(kbDocument.id, documentId),
        inArray(kbDocument.kbId, effectiveKbIds),
        eq(kbDocument.status, "ready"),
      ),
    );
  return foundDoc ?? null;
}

/** Returns cached S3 metadata for a document, fetching it from the database on cache miss. */
async function ensureDocumentS3Meta(
  documentId: string,
  ctx: KbSubagentToolsContext,
  state: ToolState,
): Promise<DocumentS3Meta | null> {
  const cached = state.s3MetaCache.get(documentId);
  if (cached) return cached;

  const foundDoc = await fetchReadyDocRecord(documentId, ctx.effectiveKbIds);
  if (!foundDoc?.s3Key) return null;

  const meta: DocumentS3Meta = {
    mimeType: foundDoc.mimeType,
    s3Key: foundDoc.s3Key,
    kbId: foundDoc.kbId,
  };
  state.s3MetaCache.set(documentId, meta);
  return meta;
}

/** Resolves a graph document node from the context cache or database, populating S3 metadata when present. */
async function resolveDocNode(
  documentId: string,
  ctx: KbSubagentToolsContext,
  state: ToolState,
): Promise<KbGraphDocumentNode | null> {
  const existing = ctx.docNodeMap.get(documentId);
  if (existing) return existing;

  const foundDoc = await fetchReadyDocRecord(documentId, ctx.effectiveKbIds);
  if (!foundDoc) return null;

  if (foundDoc.s3Key) {
    state.s3MetaCache.set(documentId, {
      mimeType: foundDoc.mimeType,
      s3Key: foundDoc.s3Key,
      kbId: foundDoc.kbId,
    });
  }

  const node: KbGraphDocumentNode = {
    id: foundDoc.id,
    name: foundDoc.name,
    documentType: foundDoc.documentType ?? "general",
    summary: foundDoc.summary ?? "",
    keyEntities: (foundDoc.keyEntities as string[]) ?? [],
    chunkCount: foundDoc.chunkCount ?? 0,
    tokenCount: foundDoc.tokenCount ?? 0,
    tableOfContents: (foundDoc.tableOfContents as KbTocEntry[]) ?? [],
  };
  ctx.docNodeMap.set(documentId, node);
  return node;
}

/** Builds a fallback table of contents from S3 chunks or fixed windows when the stored outline is empty. */
async function buildBudgetFallbackOutline(
  docNode: KbGraphDocumentNode,
  initialOutline: KbTocEntry[],
  ctx: KbSubagentToolsContext,
  state: ToolState,
): Promise<KbTocEntry[]> {
  let outline = initialOutline;
  if (outline.length === 0 && docNode.chunkCount > 0) {
    if (ctx.isFileReadMode) {
      const meta = await ensureDocumentS3Meta(docNode.id, ctx, state);
      if (meta) {
        const s3Chunks = await readS3DocumentChunksByRange({
          documentId: docNode.id,
          documentName: docNode.name,
          mimeType: meta.mimeType,
          s3Key: meta.s3Key,
          kbId: meta.kbId,
          startIndex: 0,
          endIndex: 0,
          cache: state.s3ChunkCache,
          inFlight: state.s3InFlightCache,
        });
        const cachedTexts =
          state.s3ChunkCache.get(docNode.id) ?? s3Chunks.map((c) => c.content);
        if (cachedTexts.length > 0) {
          outline = buildDeterministicToc(cachedTexts);
        }
      }
    }
    if (outline.length === 0) {
      outline = buildWindowToc(docNode.chunkCount);
    }
  }
  return outline;
}

/** Loads document chunks for the requested range from S3 (file-read mode) or Qdrant. */
async function loadDocumentChunks(
  docNode: KbGraphDocumentNode,
  startIndex: number | undefined,
  endIndex: number | undefined,
  ctx: KbSubagentToolsContext,
  state: ToolState,
): Promise<{ missingMeta: boolean; chunks: ScoredChunk[] }> {
  if (ctx.isFileReadMode) {
    const meta = await ensureDocumentS3Meta(docNode.id, ctx, state);
    if (!meta) {
      return { missingMeta: true, chunks: [] };
    }
    const chunks = await readS3DocumentChunksByRange({
      documentId: docNode.id,
      documentName: docNode.name,
      mimeType: meta.mimeType,
      s3Key: meta.s3Key,
      kbId: meta.kbId,
      startIndex,
      endIndex,
      cache: state.s3ChunkCache,
      inFlight: state.s3InFlightCache,
    });
    return { missingMeta: false, chunks };
  }

  let chunks = await getDocumentChunksByRange(
    docNode.id,
    ctx.effectiveKbIds,
    startIndex,
    endIndex,
  );
  if (chunks.length === 0) {
    const meta = await ensureDocumentS3Meta(docNode.id, ctx, state);
    if (meta) {
      chunks = await readS3DocumentChunksByRange({
        documentId: docNode.id,
        documentName: docNode.name,
        mimeType: meta.mimeType,
        s3Key: meta.s3Key,
        kbId: meta.kbId,
        startIndex,
        endIndex,
        cache: state.s3ChunkCache,
        inFlight: state.s3InFlightCache,
      });
    }
  }
  return { missingMeta: false, chunks };
}

/**
 * Builds the scoped toolset (`explore_kb_graph`, `read_kb_document`, and optional
 * `search_kb_chunks`) used by the isolated Knowledge Base reader subagent.
 */
export function buildKbSubagentTools(ctx: KbSubagentToolsContext): ToolSet {
  const state: ToolState = {
    usedTokens: 0,
    s3ChunkCache: new Map(),
    s3InFlightCache: new Map(),
    s3MetaCache: new Map(),
  };

  const tools: ToolSet = {
    explore_kb_graph: tool({
      description:
        "Traverse or search document relationship edges in the knowledge base graph.",
      inputSchema: z.object({
        query: z.string().optional(),
        startDocId: z.string().optional(),
        depth: z.number().int().min(1).max(3).optional(),
      }),
      execute: async (args) => {
        const graphResult = await exploreKbGraph({
          kbIds: ctx.effectiveKbIds,
          query: args.query,
          startDocId: args.startDocId,
          depth: args.depth,
        });
        for (const rel of graphResult.relations) {
          const key = `${rel.sourceDocId}:${rel.targetDocId}:${rel.relationType}`;
          ctx.relatedDocMap.set(key, rel);
        }
        return graphResult;
      },
    }),
    read_kb_document: tool({
      description:
        "Read an entire document or specific chunk slice from the knowledge base with context protection.",
      inputSchema: z.object({
        documentId: z.string(),
        chunkStartIndex: z.number().int().min(0).optional(),
        chunkEndIndex: z.number().int().min(0).optional(),
      }),
      execute: async (args) => {
        if (
          args.chunkStartIndex !== undefined &&
          args.chunkEndIndex !== undefined &&
          args.chunkEndIndex < args.chunkStartIndex
        ) {
          return {
            safeToRead: false,
            error:
              "chunkEndIndex must be greater than or equal to chunkStartIndex.",
          };
        }

        const docNode = await resolveDocNode(args.documentId, ctx, state);
        if (!docNode) {
          return { safeToRead: false, error: "Document not found." };
        }

        const budgetCheck = guardKbContextBudget({
          targetDoc: docNode,
          modelContextWindow: ctx.contextWindow,
          usedTokens: state.usedTokens,
          chunkStartIndex: args.chunkStartIndex,
          chunkEndIndex: args.chunkEndIndex,
        });

        if (!budgetCheck.safeToRead) {
          const outline = await buildBudgetFallbackOutline(
            docNode,
            budgetCheck.outlineFallback as KbTocEntry[],
            ctx,
            state,
          );
          return {
            safeToRead: false,
            message:
              "Reading this section exceeds context window budget. Please inspect the outline and specify a smaller chunkStartIndex and chunkEndIndex range.",
            outline,
            chunkCount: docNode.chunkCount,
          };
        }

        state.usedTokens += budgetCheck.estimatedSliceTokens;

        let loaded: { missingMeta: boolean; chunks: ScoredChunk[] };
        try {
          loaded = await loadDocumentChunks(
            docNode,
            args.chunkStartIndex,
            args.chunkEndIndex,
            ctx,
            state,
          );
        } catch (err) {
          state.usedTokens -= budgetCheck.estimatedSliceTokens;
          throw err;
        }

        if (loaded.missingMeta) {
          state.usedTokens -= budgetCheck.estimatedSliceTokens;
          return { safeToRead: false, error: "Document not found." };
        }

        if (loaded.chunks.length === 0) {
          state.usedTokens -= budgetCheck.estimatedSliceTokens;
        }

        for (const chunk of loaded.chunks) {
          ctx.addCitation({
            content: chunk.content,
            relevanceScore: 1.0,
            documentId: args.documentId,
            documentName: docNode.name,
            kbId: chunk.kbId,
            kbName: chunk.kbName,
          });
        }

        return {
          safeToRead: true,
          documentName: docNode.name,
          chunks: loaded.chunks.map((c) => ({
            chunkIndex: c.chunkIndex,
            content: c.content,
          })),
        };
      },
    }),
  };

  if (!ctx.isFileReadMode) {
    tools.search_kb_chunks = tool({
      description:
        "Retrieve specific semantic and keyword chunks filtered by query and optional document IDs.",
      inputSchema: z.object({
        query: z.string(),
        documentIds: z.array(z.string()).optional(),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      execute: async (args) => {
        const result = await hybridSearch(
          ctx.kbTarget,
          args.query,
          ctx.userId,
          args.limit ?? 5,
          args.documentIds,
          ctx.abortSignal,
          ctx.trustedConfigKbIds,
        );
        if (!result.ok)
          return { error: result.error.message, code: result.error.code };
        const { hits, degraded } = result.value;
        for (const hit of hits) {
          ctx.addCitation(hit);
        }
        return {
          ...(degraded ? { degraded } : {}),
          chunks: hits.map((h) => ({
            content: h.content,
            documentId: h.documentId,
            documentName: h.documentName,
            score: h.score,
          })),
        };
      },
    });
  }

  return tools;
}
