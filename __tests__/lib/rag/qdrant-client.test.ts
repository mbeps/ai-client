import { beforeEach, describe, expect, it, vi } from "vitest";

const mockEnv = vi.hoisted(() => ({
  RAG_MODE: "hybrid" as "hybrid" | "vector" | "file_read",
  QDRANT_URL: "http://localhost:6333" as string | undefined,
  QDRANT_API_KEY: undefined as string | undefined,
}));

const mockQdrantClient = vi.hoisted(() => ({
  collectionExists: vi.fn(),
  createCollection: vi.fn(),
  createPayloadIndex: vi.fn(),
  upsert: vi.fn(),
  query: vi.fn(),
  scroll: vi.fn(),
  getCollections: vi.fn(),
  delete: vi.fn(),
}));

const mockQdrantConstructor = vi.hoisted(() =>
  vi.fn(function () {
    return mockQdrantClient;
  }),
);

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

vi.mock("@qdrant/js-client-rest", () => {
  return {
    QdrantClient: mockQdrantConstructor,
  };
});

import { qdrantState } from "@/lib/rag/qdrant/qdrant-state";

function clearCollectionCache(): void {
  qdrantState.verifiedCollections.clear();
  qdrantState.bm25UnsupportedCollections.clear();
  qdrantState.pendingCollectionEnsures.clear();
  qdrantState.client = null;
}
import { deletePointsByDocumentId } from "@/lib/rag/qdrant/delete-points-by-document-id";
import { deletePointsByKbIds } from "@/lib/rag/qdrant/delete-points-by-kb-ids";
import { ensureQdrantCollection } from "@/lib/rag/qdrant/ensure-qdrant-collection";
import { getCollectionName } from "@/lib/rag/qdrant/get-collection-name";
import { getDocumentChunksByRange } from "@/lib/rag/qdrant/get-document-chunks-by-range";
import { searchKeywordChunks } from "@/lib/rag/qdrant/search-keyword-chunks";
import { searchSemanticVectors } from "@/lib/rag/qdrant/search-semantic-vectors";
import { upsertChunkPoints } from "@/lib/rag/qdrant/upsert-chunk-points";

describe("qdrant-client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "hybrid";
    mockEnv.QDRANT_URL = "http://localhost:6333";
    mockEnv.QDRANT_API_KEY = undefined;
    clearCollectionCache();
  });

  describe("getCollectionName", () => {
    it("formats collection name by dimensionality", () => {
      expect(getCollectionName(1024)).toBe("kb_chunks_1024");
      expect(getCollectionName(1536)).toBe("kb_chunks_1536");
      expect(getCollectionName(2048)).toBe("kb_chunks_2048");
    });
  });

  describe("ensureQdrantCollection", () => {
    it("creates collection and payload indexes when collection does not exist", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue({ exists: false });
      mockQdrantClient.createCollection.mockResolvedValue({});
      mockQdrantClient.createPayloadIndex.mockResolvedValue({});

      const name = await ensureQdrantCollection(1024);

      expect(name).toBe("kb_chunks_1024");
      expect(mockQdrantClient.collectionExists).toHaveBeenCalledWith("kb_chunks_1024");
      expect(mockQdrantClient.createCollection).toHaveBeenCalledWith("kb_chunks_1024", {
        vectors: {
          size: 1024,
          distance: "Cosine",
        },
      });
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledTimes(4);
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith("kb_chunks_1024", {
        field_name: "kbId",
        field_schema: "keyword",
      });
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith("kb_chunks_1024", {
        field_name: "documentId",
        field_schema: "keyword",
      });
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith("kb_chunks_1024", {
        field_name: "content",
        field_schema: {
          type: "text",
          tokenizer: "word",
          lowercase: true,
          scoring: true,
        },
      });
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith("kb_chunks_1024", {
        field_name: "chunkIndex",
        field_schema: "integer",
      });
    });

    it("upgrades content index with scoring: true when collection already exists", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue({ exists: true });

      const name = await ensureQdrantCollection(1536);

      expect(name).toBe("kb_chunks_1536");
      expect(mockQdrantClient.createCollection).not.toHaveBeenCalled();
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith(
        "kb_chunks_1536",
        {
          field_name: "content",
          field_schema: {
            type: "text",
            tokenizer: "word",
            lowercase: true,
            scoring: true,
          },
        },
      );
      expect(mockQdrantClient.createPayloadIndex).toHaveBeenCalledWith(
        "kb_chunks_1536",
        {
          field_name: "chunkIndex",
          field_schema: "integer",
        },
      );
    });

    it("handles boolean return from collectionExists", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);

      const name = await ensureQdrantCollection(2048);

      expect(name).toBe("kb_chunks_2048");
      expect(mockQdrantClient.createCollection).not.toHaveBeenCalled();
    });

    it("caches verified collections and skips subsequent collectionExists calls", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue({ exists: true });

      await ensureQdrantCollection(768);
      await ensureQdrantCollection(768);

      expect(mockQdrantClient.collectionExists).toHaveBeenCalledTimes(1);
    });
  });

  describe("upsertChunkPoints", () => {
    it("early returns on empty points", async () => {
      await upsertChunkPoints(1024, []);
      expect(mockQdrantClient.upsert).not.toHaveBeenCalled();
    });

    it("ensures collection and upserts points with wait: true", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.upsert.mockResolvedValue({});

      const points = [
        {
          id: "p1",
          vector: [0.1, 0.2],
          payload: {
            content: "test chunk",
            kbId: "kb1",
            documentId: "doc1",
            chunkIndex: 0,
            tokenCount: 5,
            documentName: "doc.txt",
            kbName: "Docs",
            s3Key: "key.txt",
          },
        },
      ];

      await upsertChunkPoints(2, points);

      expect(mockQdrantClient.upsert).toHaveBeenCalledWith("kb_chunks_2", {
        wait: true,
        points,
      });
    });
  });

  describe("searchSemanticVectors", () => {
    it("returns empty array when kbIds is empty", async () => {
      const res = await searchSemanticVectors(1024, [0.1], [], 5);
      expect(res).toEqual([]);
      expect(mockQdrantClient.query).not.toHaveBeenCalled();
    });

    it("queries collection with vector and kbId filter, mapping to RawChunkRow", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({
        points: [
          {
            id: "point-1",
            payload: {
              content: "Chunk content 1",
              documentId: "doc-1",
              chunkIndex: 0,
              documentName: "Manual.pdf",
              s3Key: "path/to/manual.pdf",
              kbId: "kb-1",
              kbName: "Knowledge Base",
            },
          },
        ],
      });

      const res = await searchSemanticVectors(2, [0.1, 0.2], ["kb-1"], 10);

      expect(res).toEqual([
        {
          id: "point-1",
          content: "Chunk content 1",
          documentId: "doc-1",
          chunkIndex: 0,
          documentName: "Manual.pdf",
          s3Key: "path/to/manual.pdf",
          kbId: "kb-1",
          kbName: "Knowledge Base",
        },
      ]);
      expect(mockQdrantClient.query).toHaveBeenCalledWith("kb_chunks_2", {
        query: [0.1, 0.2],
        filter: {
          must: [
            {
              key: "kbId",
              match: { any: ["kb-1"] },
            },
          ],
        },
        limit: 10,
        with_payload: true,
      });
    });

    it("handles null/missing payload gracefully", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({
        points: [{ id: "point-empty", payload: null }],
      });

      const res = await searchSemanticVectors(2, [0.1, 0.2], ["kb-1"], 10);
      expect(res).toEqual([
        {
          id: "point-empty",
          content: "",
          documentId: "",
          chunkIndex: 0,
          documentName: "",
          s3Key: "",
          kbId: undefined,
          kbName: undefined,
        },
      ]);
    });

    it("handles undefined points response in searchSemanticVectors", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({});

      const res = await searchSemanticVectors(2, [0.1, 0.2], ["kb-1"], 10);
      expect(res).toEqual([]);
    });

    it("appends documentId filter when documentIds array is non-empty", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({ points: [] });

      await searchSemanticVectors(2, [0.1, 0.2], ["kb-1"], 10, ["doc-1", "doc-2"]);

      expect(mockQdrantClient.query).toHaveBeenCalledWith("kb_chunks_2", {
        query: [0.1, 0.2],
        filter: {
          must: [
            { key: "kbId", match: { any: ["kb-1"] } },
            { key: "documentId", match: { any: ["doc-1", "doc-2"] } },
          ],
        },
        limit: 10,
        with_payload: true,
      });
    });
  });

  describe("searchKeywordChunks", () => {
    it("returns empty array for empty kbIds or empty query text", async () => {
      expect(await searchKeywordChunks(1024, "test", [], 5)).toEqual([]);
      expect(await searchKeywordChunks(1024, "   ", ["kb-1"], 5)).toEqual([]);
      expect(mockQdrantClient.query).not.toHaveBeenCalled();
    });

    it("queries collection with text match filter on content", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({
        points: [
          {
            id: "point-2",
            payload: {
              content: "Keyword match content",
              documentId: "doc-2",
              chunkIndex: 1,
              documentName: "Guide.pdf",
              s3Key: "path/guide.pdf",
              kbId: "kb-2",
              kbName: "Guides",
            },
          },
        ],
      });

      const res = await searchKeywordChunks(1024, "query text", ["kb-2"], 5);

      expect(res).toHaveLength(1);
      expect(res[0].content).toBe("Keyword match content");
      expect(mockQdrantClient.query).toHaveBeenCalledWith("kb_chunks_1024", {
        query: { text: "query text" },
        using: "content",
        filter: {
          must: [
            {
              key: "kbId",
              match: { any: ["kb-2"] },
            },
          ],
        },
        limit: 5,
        with_payload: true,
      });
    });

    it("handles undefined points response in searchKeywordChunks", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({});

      const res = await searchKeywordChunks(1024, "query text", ["kb-2"], 5);
      expect(res).toEqual([]);
    });

    it("appends documentId filter when documentIds array is non-empty", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query.mockResolvedValue({ points: [] });

      await searchKeywordChunks(1024, "query text", ["kb-2"], 5, ["doc-2"]);

      expect(mockQdrantClient.query).toHaveBeenCalledWith("kb_chunks_1024", {
        query: { text: "query text" },
        using: "content",
        filter: {
          must: [
            { key: "kbId", match: { any: ["kb-2"] } },
            { key: "documentId", match: { any: ["doc-2"] } },
          ],
        },
        limit: 5,
        with_payload: true,
      });
    });

    it("rethrows transient 503 error without poisoning BM25 cache", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query
        .mockRejectedValueOnce(Object.assign(new Error("Service Unavailable"), { status: 503 }))
        .mockResolvedValueOnce({
          points: [{ id: "p-bm25", payload: { content: "Recovered BM25", documentId: "doc-1" } }],
        });

      await expect(
        searchKeywordChunks(1024, "query text", ["kb-2"], 5),
      ).rejects.toThrow("Service Unavailable");

      const secondRes = await searchKeywordChunks(1024, "query text", ["kb-2"], 5);
      expect(secondRes).toHaveLength(1);
      expect(mockQdrantClient.query).toHaveBeenLastCalledWith(
        "kb_chunks_1024",
        expect.objectContaining({ query: { text: "query text" }, using: "content" }),
      );
    });

    it("caches fallback on 400 or 422 BM25 rejection", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query
        .mockRejectedValueOnce(Object.assign(new Error("Bad Request"), { status: 400 }))
        .mockResolvedValueOnce({
          points: [{ id: "p-fb-1", payload: { content: "Fallback 1", documentId: "doc-1" } }],
        })
        .mockResolvedValueOnce({
          points: [{ id: "p-fb-2", payload: { content: "Fallback 2", documentId: "doc-1" } }],
        });

      const first = await searchKeywordChunks(1024, "query text", ["kb-2"], 5);
      expect(first[0].content).toBe("Fallback 1");

      // Subsequent query uses fallback directly without attempting BM25
      const second = await searchKeywordChunks(1024, "query text", ["kb-2"], 5);
      expect(second[0].content).toBe("Fallback 2");
      expect(mockQdrantClient.query).toHaveBeenCalledTimes(3);
    });
  });

  describe("getDocumentChunksByRange", () => {
    it("returns empty array when kbIds is empty", async () => {
      const res = await getDocumentChunksByRange("doc-1", []);
      expect(res).toEqual([]);
      expect(mockQdrantClient.getCollections).not.toHaveBeenCalled();
    });

    it("fetches chunks from matching collections, filters by range, and sorts ascending", async () => {
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [
          { name: "kb_chunks_1024" },
          { name: "unrelated_collection" },
        ],
      });
      mockQdrantClient.scroll.mockResolvedValue({
        points: [
          {
            id: "p0",
            payload: {
              content: "chunk 0",
              chunkIndex: 0,
              documentId: "doc-1",
              documentName: "doc.txt",
              s3Key: "s3/doc.txt",
              kbId: "kb-1",
              kbName: "KB 1",
            },
          },
          {
            id: "p3",
            payload: {
              content: "chunk 3",
              chunkIndex: 3,
              documentId: "doc-1",
              documentName: "doc.txt",
              s3Key: "s3/doc.txt",
              kbId: "kb-1",
              kbName: "KB 1",
            },
          },
          {
            id: "p1",
            payload: {
              content: "chunk 1",
              chunkIndex: 1,
              documentId: "doc-1",
              documentName: "doc.txt",
              s3Key: "s3/doc.txt",
              kbId: "kb-1",
              kbName: "KB 1",
            },
          },
          {
            id: "p5",
            payload: {
              content: "chunk 5",
              chunkIndex: 5,
              documentId: "doc-1",
              documentName: "doc.txt",
              s3Key: "s3/doc.txt",
              kbId: "kb-1",
              kbName: "KB 1",
            },
          },
        ],
      });

      const res = await getDocumentChunksByRange("doc-1", ["kb-1"], 1, 3);

      expect(mockQdrantClient.scroll).toHaveBeenCalledWith("kb_chunks_1024", {
        filter: {
          must: [
            { key: "documentId", match: { value: "doc-1" } },
            { key: "kbId", match: { any: ["kb-1"] } },
            { key: "chunkIndex", range: { gte: 1, lte: 3 } },
          ],
        },
        limit: 250,
        with_payload: true,
      });

      // Filtered to [1, 3] and sorted ascending
      expect(res).toHaveLength(2);
      expect(res[0].chunkIndex).toBe(1);
      expect(res[1].chunkIndex).toBe(3);
    });

    it("handles undefined startIndex, endIndex, and missing points", async () => {
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [{ name: "kb_chunks_1024" }],
      });
      mockQdrantClient.scroll.mockResolvedValue({});

      const res = await getDocumentChunksByRange("doc-1", ["kb-1"]);
      expect(res).toEqual([]);
    });

    it("breaks after first matching collection and caps scroll pages at 20", async () => {
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [
          { name: "kb_chunks_1024" },
          { name: "kb_chunks_1536" },
        ],
      });
      mockQdrantClient.scroll.mockImplementation(async (_col, opts) => {
        const offset = (opts as { offset?: number }).offset ?? 0;
        return {
          points: [
            {
              id: `p-${offset}`,
              payload: {
                content: `chunk ${offset}`,
                chunkIndex: offset,
                documentId: "doc-1",
              },
            },
          ],
          next_page_offset: offset + 1,
        };
      });

      const res = await getDocumentChunksByRange("doc-1", ["kb-1"]);
      expect(mockQdrantClient.scroll).toHaveBeenCalledTimes(20);
      expect(mockQdrantClient.scroll).not.toHaveBeenCalledWith(
        "kb_chunks_1536",
        expect.anything(),
      );
      expect(res).toHaveLength(20);
    });
  });

  describe("deletePointsByDocumentId", () => {
    it("deletes from all collections matching kb_chunks_", async () => {
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [
          { name: "kb_chunks_1024" },
          { name: "kb_chunks_1536" },
          { name: "other_collection" },
        ],
      });
      mockQdrantClient.delete.mockResolvedValue({});

      await deletePointsByDocumentId("doc-123");

      expect(mockQdrantClient.delete).toHaveBeenCalledTimes(2);
      expect(mockQdrantClient.delete).toHaveBeenCalledWith("kb_chunks_1024", {
        wait: true,
        filter: {
          must: [{ key: "documentId", match: { value: "doc-123" } }],
        },
      });
      expect(mockQdrantClient.delete).toHaveBeenCalledWith("kb_chunks_1536", {
        wait: true,
        filter: {
          must: [{ key: "documentId", match: { value: "doc-123" } }],
        },
      });
    });
  });

  describe("deletePointsByKbIds", () => {
    it("early returns when kbIds is empty", async () => {
      await deletePointsByKbIds([]);
      expect(mockQdrantClient.getCollections).not.toHaveBeenCalled();
    });

    it("deletes points matching kbIds across collections", async () => {
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [
          { name: "kb_chunks_2048" },
          { name: "non_matching_collection" },
        ],
      });
      mockQdrantClient.delete.mockResolvedValue({});

      await deletePointsByKbIds(["kb-1", "kb-2"]);

      expect(mockQdrantClient.delete).toHaveBeenCalledTimes(1);
      expect(mockQdrantClient.delete).toHaveBeenCalledWith("kb_chunks_2048", {
        wait: true,
        filter: {
          must: [{ key: "kbId", match: { any: ["kb-1", "kb-2"] } }],
        },
      });
    });
  });

  describe("file_read mode and unconfigured QDRANT_URL no-op behavior", () => {
    it.each([
      { label: "RAG_MODE=file_read", mode: "file_read" as const, url: "http://localhost:6333" },
      { label: "QDRANT_URL undefined", mode: "hybrid" as const, url: undefined },
    ])("no-ops all Qdrant operations without instantiating QdrantClient when $label", async ({ mode, url }) => {
      mockEnv.RAG_MODE = mode;
      mockEnv.QDRANT_URL = url;

      expect(await ensureQdrantCollection(1024)).toBe("kb_chunks_1024");
      await expect(
        upsertChunkPoints(1024, [
          {
            id: "p1",
            vector: [0.1],
            payload: {
              content: "c",
              kbId: "kb1",
              documentId: "doc1",
              chunkIndex: 0,
              tokenCount: 1,
              documentName: "d.txt",
              kbName: "KB",
              s3Key: "k",
            },
          },
        ]),
      ).resolves.toBeUndefined();
      expect(await searchSemanticVectors(1024, [0.1], ["kb-1"], 5)).toEqual([]);
      expect(await searchKeywordChunks(1024, "query", ["kb-1"], 5)).toEqual([]);
      expect(await getDocumentChunksByRange("doc-1", ["kb-1"])).toEqual([]);
      await expect(deletePointsByDocumentId("doc-1")).resolves.toBeUndefined();
      await expect(deletePointsByKbIds(["kb-1"])).resolves.toBeUndefined();

      expect(mockQdrantConstructor).not.toHaveBeenCalled();
      expect(mockQdrantClient.collectionExists).not.toHaveBeenCalled();
      expect(mockQdrantClient.upsert).not.toHaveBeenCalled();
      expect(mockQdrantClient.query).not.toHaveBeenCalled();
      expect(mockQdrantClient.scroll).not.toHaveBeenCalled();
      expect(mockQdrantClient.getCollections).not.toHaveBeenCalled();
      expect(mockQdrantClient.delete).not.toHaveBeenCalled();
    });

    it("lazily instantiates QdrantClient with apiKey when configured", async () => {
      mockEnv.QDRANT_API_KEY = "my-api-key";
      mockQdrantClient.collectionExists.mockResolvedValue(true);

      await ensureQdrantCollection(1024);
      await ensureQdrantCollection(1536);

      expect(mockQdrantConstructor).toHaveBeenCalledTimes(1);
      expect(mockQdrantConstructor).toHaveBeenCalledWith({
        url: "http://localhost:6333",
        apiKey: "my-api-key",
        timeout: 15_000,
        checkCompatibility: false,
      });
    });

    it("batches upsertChunkPoints in chunks of 150", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      const points = Array.from({ length: 200 }, (_, i) => ({
        id: `pt-${i}`,
        vector: [0.1],
        payload: {
          content: `c-${i}`,
          kbId: "kb-1",
          documentId: "doc-1",
          chunkIndex: i,
          tokenCount: 5,
          documentName: "doc.md",
          kbName: "KB",
          s3Key: "k",
        },
      }));

      await upsertChunkPoints(1024, points);
      expect(mockQdrantClient.upsert).toHaveBeenCalledTimes(2);
      expect(mockQdrantClient.upsert.mock.calls[0][1].points).toHaveLength(150);
      expect(mockQdrantClient.upsert.mock.calls[1][1].points).toHaveLength(50);
    });

    it("deduplicates concurrent ensureQdrantCollection calls and ignores 409 on createCollection", async () => {
      mockQdrantClient.collectionExists.mockResolvedValue(false);
      mockQdrantClient.createCollection.mockRejectedValueOnce(
        Object.assign(new Error("Already exists"), { status: 409 }),
      );

      const [c1, c2] = await Promise.all([
        ensureQdrantCollection(1024),
        ensureQdrantCollection(1024),
      ]);
      expect(c1).toBe("kb_chunks_1024");
      expect(c2).toBe("kb_chunks_1024");
      expect(mockQdrantClient.collectionExists).toHaveBeenCalledTimes(1);
    });

    it("pushes chunkIndex range filter and paginates next_page_offset in getDocumentChunksByRange", async () => {
      mockQdrantClient.getCollections.mockResolvedValueOnce({
        collections: [{ name: "kb_chunks_1024" }],
      });
      mockQdrantClient.scroll
        .mockResolvedValueOnce({
          points: [{ id: "1", payload: { chunkIndex: 1, content: "a" } }],
          next_page_offset: "offset-2",
        })
        .mockResolvedValueOnce({
          points: [{ id: "2", payload: { chunkIndex: 2, content: "b" } }],
          next_page_offset: null,
        });

      const chunks = await getDocumentChunksByRange("doc-1", ["kb-1"], 1, 2);
      expect(chunks.map((c) => c.chunkIndex)).toEqual([1, 2]);
      expect(mockQdrantClient.scroll).toHaveBeenCalledTimes(2);
      expect(mockQdrantClient.scroll.mock.calls[0][1].filter.must).toContainEqual({
        key: "chunkIndex",
        range: { gte: 1, lte: 2 },
      });
    });

    it("rethrows non-409 createCollection errors and falls back on BM25 failure", async () => {
      mockQdrantClient.collectionExists.mockResolvedValueOnce(false);
      mockQdrantClient.createCollection.mockRejectedValueOnce(
        Object.assign(new Error("Internal Qdrant error"), { status: 500 }),
      );
      await expect(ensureQdrantCollection(2048)).rejects.toThrow("Internal Qdrant error");

      clearCollectionCache();
      mockQdrantClient.collectionExists.mockResolvedValue(true);
      mockQdrantClient.query
        .mockRejectedValueOnce(
          Object.assign(new Error("BM25 unsupported"), { status: 400 }),
        )
        .mockResolvedValueOnce({ points: [{ id: "1", payload: { content: "hit" } }] })
        .mockResolvedValueOnce({ points: [{ id: "2", payload: { content: "hit2" } }] });

      const first = await searchKeywordChunks(1024, "hit", ["kb-1"], 5);
      expect(first).toHaveLength(1);
      const second = await searchKeywordChunks(1024, "hit", ["kb-1"], 5);
      expect(second).toHaveLength(1);

      // Cover createPayloadIndex failure on existing collection & undefined fallbackRes.points
      clearCollectionCache();
      mockQdrantClient.collectionExists.mockResolvedValueOnce(true);
      mockQdrantClient.createPayloadIndex
        .mockRejectedValueOnce(new Error("idx err 1"))
        .mockRejectedValueOnce(new Error("idx err 2"));
      mockQdrantClient.query
        .mockRejectedValueOnce(
          Object.assign(new Error("BM25 unsupported"), { status: 422 }),
        )
        .mockResolvedValueOnce({ points: undefined });
      expect(await searchKeywordChunks(1024, "hit", ["kb-1"], 5)).toEqual([]);

      // Cover startIndex-only and endIndex-only range filters
      mockQdrantClient.getCollections.mockResolvedValue({
        collections: [{ name: "kb_chunks_1024" }],
      });
      mockQdrantClient.scroll.mockResolvedValue({ points: [], next_page_offset: null });
      await getDocumentChunksByRange("doc-1", ["kb-1"], 1, undefined);
      await getDocumentChunksByRange("doc-1", ["kb-1"], undefined, 5);
    });
  });
});
