vi.mock("@/config/env", () => ({
  env: {
    RAG_TOP_K: 5,
  },
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { hybridSearch } from "@/lib/rag/hybrid-search";

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));
const accessibleWhereMock = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: accessibleWhereMock,
}));
const checkRateLimitMock = vi.hoisted(() =>
  vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
);
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: checkRateLimitMock,
}));

const embedQueryMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/embed-query", () => ({
  embedQuery: embedQueryMock,
}));

const isRateLimitErrorMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error/is-rate-limit-error", () => ({
  isRateLimitError: isRateLimitErrorMock,
}));

const normalizeRateLimitMessageMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error/normalize-rate-limit-message", () => ({
  normalizeRateLimitMessage: normalizeRateLimitMessageMock,
}));

const applyRRFMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rag/apply-rrf", () => ({
  applyRRF: applyRRFMock,
}));

const searchSemanticVectorsMock = vi.hoisted(() => vi.fn());
const searchKeywordChunksMock = vi.hoisted(() => vi.fn());
const deletePointsByDocumentIdMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/rag/qdrant/search-semantic-vectors", () => ({ searchSemanticVectors: searchSemanticVectorsMock }));
vi.mock("@/lib/rag/qdrant/search-keyword-chunks", () => ({ searchKeywordChunks: searchKeywordChunksMock }));
vi.mock("@/lib/rag/qdrant/delete-points-by-document-id", () => ({ deletePointsByDocumentId: deletePointsByDocumentIdMock }));

describe("hybridSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const setupKbMock = (
    rows: Array<{ id: string; userId?: string; indexStatus: string }>,
  ) => {
    const normalized = rows.map((row) => ({
      userId: "user-1",
      ...row,
    }));
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockImplementation(() => {
        const promise = Promise.resolve(normalized);
        return Object.assign(promise, {
          limit: vi.fn().mockResolvedValue(normalized),
        });
      }),
    };
    dbMock.select.mockReturnValue(mockSelect);
  };

  it("returns empty array when query is empty or whitespace", async () => {
    const result = await hybridSearch("kb-1", "   ", "user-1");
    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("returns empty array without touching the DB when every supplied kb id is falsy", async () => {
    const result = await hybridSearch(["", ""], "test query", "user-1");

    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(embedQueryMock).not.toHaveBeenCalled();
  });

  it("returns empty array without touching the DB for an empty kb id array", async () => {
    const result = await hybridSearch([], "test query", "user-1");

    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("drops falsy kb ids but still searches when at least one id survives", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValue([]);
    searchKeywordChunksMock.mockResolvedValue([]);
    applyRRFMock.mockReturnValue([]);

    const result = await hybridSearch(["", "kb-1", ""], "test query", "user-1");

    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(dbMock.select).toHaveBeenCalledTimes(1);
    expect(embedQueryMock).toHaveBeenCalledWith("test query", "user-1");
    expect(searchSemanticVectorsMock).toHaveBeenCalledWith(1, [0.1], ["kb-1"], 20);
    expect(searchKeywordChunksMock).toHaveBeenCalledWith(1, "test query", ["kb-1"], 20);
  });

  it("returns concealed failure when knowledge base is not found or belongs to another tenant", async () => {
    setupKbMock([]);

    await expect(hybridSearch("kb-1", "test query", "user-1")).resolves.toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("filters knowledge base query with accessibleWhere use check for tenant isolation", async () => {
    let capturedCondition: any = null;
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockImplementation((condition) => {
        capturedCondition = condition;
        return Promise.resolve([
          { id: "kb-1", userId: "user-42", indexStatus: "ready" },
        ]);
      }),
    };
    dbMock.select.mockReturnValue(mockSelect);
    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValue([]);
    searchKeywordChunksMock.mockResolvedValue([]);
    applyRRFMock.mockReturnValue([]);

    await hybridSearch("kb-1", "test query", "user-42");

    expect(accessibleWhereMock).toHaveBeenCalledWith(
      "knowledgebase",
      "user-42",
      "use",
    );
    expect(capturedCondition).toBeDefined();
    const hasValue = (obj: any, target: string): boolean => {
      if (obj === target) return true;
      if (!obj || typeof obj !== "object") return false;
      if (obj.value === target) return true;
      if (Array.isArray(obj)) return obj.some((item) => hasValue(item, target));
      if (obj.queryChunks) return hasValue(obj.queryChunks, target);
      return false;
    };
    expect(hasValue(capturedCondition, "kb-1")).toBe(true);
  });

  it("groups shared KBs by owner, embeds per owner, and rate-limits foreign owners", async () => {
    setupKbMock([
      { id: "kb-own", userId: "user-1", indexStatus: "ready" },
      { id: "kb-shared-1", userId: "owner-a", indexStatus: "ready" },
      { id: "kb-shared-2", userId: "owner-a", indexStatus: "ready" },
    ]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);
    searchSemanticVectorsMock.mockResolvedValue([]);
    searchKeywordChunksMock.mockResolvedValue([]);
    applyRRFMock.mockReturnValue([]);

    await hybridSearch(
      ["kb-own", "kb-shared-1", "kb-shared-2"],
      "test query",
      "user-1",
    );

    expect(checkRateLimitMock).toHaveBeenCalledTimes(1);
    expect(checkRateLimitMock).toHaveBeenCalledWith("kb-shared:user-1", 30);
    expect(embedQueryMock).toHaveBeenCalledWith("test query", "user-1");
    expect(embedQueryMock).toHaveBeenCalledWith("test query", "owner-a");
    expect(searchSemanticVectorsMock).toHaveBeenCalledWith(
      2,
      [0.1, 0.2],
      ["kb-shared-1", "kb-shared-2"],
      20,
    );
  });

  it("returns RATE_LIMIT when shared KB rate limit is exceeded", async () => {
    setupKbMock([{ id: "kb-shared", userId: "owner-a", indexStatus: "ready" }]);
    checkRateLimitMock.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 12,
    });

    await expect(
      hybridSearch("kb-shared", "test query", "user-1"),
    ).resolves.toMatchObject({ ok: false, error: { code: "RATE_LIMIT", retryAfterSeconds: 12 } });
    expect(embedQueryMock).not.toHaveBeenCalled();
  });

  it("returns KB_NOT_READY when KB indexStatus is not ready", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "processing" }]);

    await expect(hybridSearch("kb-1", "test query", "user-1")).resolves.toMatchObject({ ok: false, error: { code: "KB_NOT_READY" } });
  });

  it("returns RATE_LIMIT when embedding fails with rate limit", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockRejectedValue(new Error("Rate limit"));
    isRateLimitErrorMock.mockReturnValue(true);
    normalizeRateLimitMessageMock.mockReturnValue("Normalized rate limit");

    await expect(hybridSearch("kb-1", "test query", "user-1")).resolves.toMatchObject({ ok: false, error: { code: "RATE_LIMIT" } });
  });

  it("executes hybrid search in Qdrant and applies RRF when ready", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockResolvedValueOnce([{ id: "chunk-1" }]);
    searchKeywordChunksMock.mockResolvedValueOnce([{ id: "chunk-2" }]);
    applyRRFMock.mockReturnValue([{ id: "chunk-1" }]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-1" }], degraded: false } });
    expect(searchSemanticVectorsMock).toHaveBeenCalledWith(2, [0.1, 0.2], ["kb-1"], 20);
    expect(searchKeywordChunksMock).toHaveBeenCalledWith(2, "test query", ["kb-1"], 20);
    expect(applyRRFMock).toHaveBeenCalledWith(
      [{ id: "chunk-1" }],
      [{ id: "chunk-2" }],
      5,
    );
  });

  it("executes multi-KB hybrid search across multiple ready KBs", async () => {
    setupKbMock([
      { id: "kb-1", indexStatus: "ready" },
      { id: "kb-2", indexStatus: "ready" },
    ]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockResolvedValueOnce([
      { id: "chunk-1", kb_id: "kb-1", kb_name: "Docs" },
    ]);
    searchKeywordChunksMock.mockResolvedValueOnce([
      { id: "chunk-2", kb_id: "kb-2", kb_name: "Manuals" },
    ]);

    applyRRFMock.mockReturnValue([
      { id: "chunk-1", kbId: "kb-1", kbName: "Docs" },
    ]);

    const result = await hybridSearch(
      ["kb-1", "kb-2"],
      "multi kb query",
      "user-1",
      5,
    );
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-1", kbId: "kb-1", kbName: "Docs" }], degraded: false } });
    expect(searchSemanticVectorsMock).toHaveBeenCalledWith(
      2,
      [0.1, 0.2],
      ["kb-1", "kb-2"],
      20,
    );
    expect(searchKeywordChunksMock).toHaveBeenCalledWith(
      2,
      "multi kb query",
      ["kb-1", "kb-2"],
      20,
    );
    expect(applyRRFMock).toHaveBeenCalledWith(
      [{ id: "chunk-1", kb_id: "kb-1", kb_name: "Docs" }],
      [{ id: "chunk-2", kb_id: "kb-2", kb_name: "Manuals" }],
      5,
    );
  });

  it("rethrows error when embedding throws a non-rate-limit error", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockRejectedValue(new Error("Database connection lost"));
    isRateLimitErrorMock.mockReturnValue(false);

    await expect(
      hybridSearch("kb-1", "test query", "user-1"),
    ).rejects.toThrow("Database connection lost");
  });

  it("catches semantic search error and falls back to empty vectorRows", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockRejectedValueOnce(new Error("Qdrant connection lost"));
    searchKeywordChunksMock.mockResolvedValueOnce([{ id: "chunk-2" }]);
    applyRRFMock.mockReturnValue([{ id: "chunk-2" }]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-2" }], degraded: true } });
    expect(applyRRFMock).toHaveBeenCalledWith([], [{ id: "chunk-2" }], 5);
  });

  it("catches keyword search error and falls back to empty ftsRows", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockResolvedValueOnce([{ id: "chunk-1" }]);
    searchKeywordChunksMock.mockRejectedValueOnce(new Error("Keyword search failed"));
    applyRRFMock.mockReturnValue([{ id: "chunk-1" }]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-1" }], degraded: true } });
    expect(applyRRFMock).toHaveBeenCalledWith([{ id: "chunk-1" }], [], 5);
  });

  it("handles non-Error thrown in semantic search catch block gracefully", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockRejectedValueOnce("Non-error string failure");
    searchKeywordChunksMock.mockResolvedValueOnce([{ id: "chunk-2" }]);
    applyRRFMock.mockReturnValue([{ id: "chunk-2" }]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-2" }], degraded: true } });
  });

  it("handles non-Error thrown in keyword search catch block gracefully", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);

    searchSemanticVectorsMock.mockResolvedValueOnce([{ id: "chunk-1" }]);
    searchKeywordChunksMock.mockRejectedValueOnce("Non-error string failure");
    applyRRFMock.mockReturnValue([{ id: "chunk-1" }]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [{ id: "chunk-1" }], degraded: true } });
  });

  it("distinguishes total retrieval failure from two empty successful searches", async () => {
    setupKbMock([{ id: "kb-1", userId: "user-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);
    searchSemanticVectorsMock.mockRejectedValueOnce(new Error("secret"));
    searchKeywordChunksMock.mockRejectedValueOnce(new Error("second failure"));
    await expect(hybridSearch("kb-1", "query", "user-1")).resolves.toEqual({
      ok: false,
      error: { code: "UPSTREAM_HTTP", message: "Knowledge base search is unavailable" },
    });
    expect(applyRRFMock).not.toHaveBeenCalled();
  });

  it("forwards optional documentIds to searchSemanticVectors and searchKeywordChunks", async () => {
    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1, 0.2]);
    searchSemanticVectorsMock.mockResolvedValueOnce([]);
    searchKeywordChunksMock.mockResolvedValueOnce([]);
    applyRRFMock.mockReturnValue([]);

    await hybridSearch("kb-1", "test query", "user-1", 5, ["doc-abc", "doc-xyz"]);

    expect(searchSemanticVectorsMock).toHaveBeenCalledWith(
      2,
      [0.1, 0.2],
      ["kb-1"],
      20,
      ["doc-abc", "doc-xyz"],
    );
    expect(searchKeywordChunksMock).toHaveBeenCalledWith(
      2,
      "test query",
      ["kb-1"],
      20,
      ["doc-abc", "doc-xyz"],
    );
  });

  it("excludes chunks for deleted documents and schedules Qdrant cleanup", async () => {
    const kbSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "kb-1", indexStatus: "ready" }]),
    };
    const docSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "doc-live" }]),
    };
    dbMock.select
      .mockReturnValueOnce(kbSelect)
      .mockReturnValueOnce(docSelect);

    embedQueryMock.mockResolvedValue([0.1, 0.2]);
    searchSemanticVectorsMock.mockResolvedValueOnce([
      { id: "c-live", documentId: "doc-live", content: "live" },
      { id: "c-stale", documentId: "doc-deleted", content: "stale" },
    ]);
    searchKeywordChunksMock.mockResolvedValueOnce([
      { id: "c-stale-2", documentId: "doc-deleted", content: "stale 2" },
    ]);
    applyRRFMock.mockReturnValue([
      { id: "c-live", documentId: "doc-live", content: "live" },
    ]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);

    expect(result).toEqual({ ok: true, value: { hits: [
      { id: "c-live", documentId: "doc-live", content: "live" },
    ], degraded: false } });
    expect(applyRRFMock).toHaveBeenCalledWith(
      [{ id: "c-live", documentId: "doc-live", content: "live" }],
      [],
      5,
    );
    expect(deletePointsByDocumentIdMock).toHaveBeenCalledWith("doc-deleted");
  });

  it("logs warning and still returns live chunks when stale Qdrant cleanup fails", async () => {
    const kbSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "kb-1", indexStatus: "ready" }]),
    };
    const docSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce(kbSelect)
      .mockReturnValueOnce(docSelect);

    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValueOnce([
      { id: "c-stale", documentId: "doc-deleted", content: "stale" },
    ]);
    searchKeywordChunksMock.mockResolvedValueOnce([]);
    deletePointsByDocumentIdMock.mockRejectedValueOnce(new Error("Qdrant down"));
    applyRRFMock.mockReturnValue([]);

    const result = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    await Promise.resolve();
    await Promise.resolve();
  });

  it("handles non-Error rejection in stale Qdrant cleanup and keeps all chunks when none are stale", async () => {
    const kbSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "kb-1", indexStatus: "ready" }]),
    };
    const docSelectAllLive = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ id: "doc-live" }]),
    };
    dbMock.select
      .mockReturnValueOnce(kbSelect)
      .mockReturnValueOnce(docSelectAllLive);

    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValueOnce([
      { id: "c-live", documentId: "doc-live", content: "live" },
    ]);
    searchKeywordChunksMock.mockResolvedValueOnce([]);
    applyRRFMock.mockReturnValue([
      { id: "c-live", documentId: "doc-live", content: "live" },
    ]);

    const liveResult = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(liveResult).toEqual({ ok: true, value: { hits: [
      { id: "c-live", documentId: "doc-live", content: "live" },
    ], degraded: false } });

    const docSelectNoneLive = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([]),
    };
    dbMock.select
      .mockReturnValueOnce(kbSelect)
      .mockReturnValueOnce(docSelectNoneLive);

    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValueOnce([
      { id: "c-stale", documentId: "doc-deleted", content: "stale" },
    ]);
    searchKeywordChunksMock.mockResolvedValueOnce([]);
    deletePointsByDocumentIdMock.mockRejectedValueOnce("string error");
    applyRRFMock.mockReturnValue([]);

    const staleResult = await hybridSearch("kb-1", "test query", "user-1", 5);
    expect(staleResult).toEqual({ ok: true, value: { hits: [], degraded: false } });
    await Promise.resolve();
    await Promise.resolve();
  });

  it("returns empty array when topK <= 0 and forwards abortSignal when provided", async () => {
    expect(await hybridSearch("kb-1", "test query", "user-1", 0)).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(await hybridSearch("kb-1", "test query", "user-1", -1)).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(dbMock.select).not.toHaveBeenCalled();

    setupKbMock([{ id: "kb-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValue([]);
    searchKeywordChunksMock.mockResolvedValue([]);
    applyRRFMock.mockReturnValue([]);

    const controller = new AbortController();
    await hybridSearch("kb-1", "test query", "user-1", 5, undefined, controller.signal);
    expect(embedQueryMock).toHaveBeenCalledWith(
      "test query",
      "user-1",
      controller.signal,
    );
  });

  it("allows owner-configured KBs passed via trustedConfigKbIds", async () => {
    setupKbMock([{ id: "kb-cfg", userId: "owner-1", indexStatus: "ready" }]);
    embedQueryMock.mockResolvedValue([0.1]);
    searchSemanticVectorsMock.mockResolvedValue([]);
    searchKeywordChunksMock.mockResolvedValue([]);
    applyRRFMock.mockReturnValue([]);

    const result = await hybridSearch(
      "kb-cfg",
      "config query",
      "actor-1",
      5,
      undefined,
      undefined,
      ["kb-cfg"],
    );
    expect(result).toEqual({ ok: true, value: { hits: [], degraded: false } });
    expect(embedQueryMock).toHaveBeenCalledWith("config query", "owner-1");
  });
});
