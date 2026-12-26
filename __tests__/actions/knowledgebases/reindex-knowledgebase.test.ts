// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "where", "update", "set", "for", "limit"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.transaction = vi.fn().mockImplementation(async (cb: (tx: any) => any) => cb(c));
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const sendMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inngest/client", () => ({
  inngest: { send: sendMock },
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { reindexKnowledgebase } from "@/actions/knowledgebases/reindex-knowledgebase";

const KB_ID = "44444444-4444-4444-8444-444444444444";

describe("reindexKnowledgebase action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.for.mockReturnValue(chainable);
    chainable.limit.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(async (cb: (tx: any) => any) => cb(chainable));
    sendMock.mockResolvedValue({ ids: ["event-1"] });
  });

  it("returns NOT_FOUND when knowledgebase is not found or not owned by user", async () => {
    chainable.for.mockResolvedValueOnce([]);

    const result = await reindexKnowledgebase(KB_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NOT_FOUND");
    }
  });

  it("locks KB for update, checks processing docs inside tx, dispatches inngest, and does not reset kbDocument rows", async () => {
    // 1. KB lookup with .for("update")
    chainable.for.mockResolvedValueOnce([
      { id: KB_ID, userId: "user-1", indexStatus: "stale" },
    ]);
    // 2. Processing docs check with .limit(1)
    chainable.limit.mockResolvedValueOnce([]);
    // 3. KB update in tx -> .where returns chainable, then 4. doc select -> .where returns docs
    let whereCall = 0;
    chainable.where.mockImplementation(() => {
      whereCall++;
      if (whereCall === 4) return Promise.resolve([{ id: "doc-1" }, { id: "doc-2" }]);
      return chainable;
    });

    const result = await reindexKnowledgebase(KB_ID);

    expect(result).toEqual({
      ok: true,
      value: { processedCount: 2, failedCount: 0 },
    });
    expect(chainable.transaction).toHaveBeenCalledTimes(1);
    expect(chainable.for).toHaveBeenCalledWith("update");
    expect(chainable.update).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith({
      name: "knowledgebase/reindex",
      data: { kbId: KB_ID, userId: "user-1" },
    });
  });

  it("rolls back indexStatus to prior value when inngest.send fails and preserves ready docs", async () => {
    // 1. KB lookup with .for("update")
    chainable.for.mockResolvedValueOnce([
      { id: KB_ID, userId: "user-1", indexStatus: "ready" },
    ]);
    // 2. Processing docs check with .limit(1)
    chainable.limit.mockResolvedValueOnce([]);
    // 3. Doc select
    let whereCall = 0;
    chainable.where.mockImplementation(() => {
      whereCall++;
      if (whereCall === 4) return Promise.resolve([{ id: "doc-1" }]);
      return chainable;
    });
    // 4. Inngest dispatch failure
    sendMock.mockRejectedValueOnce(new Error("Inngest dispatch failed"));

    const result = await reindexKnowledgebase(KB_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL");
    }

    expect(chainable.transaction).toHaveBeenCalledTimes(1);
    expect(chainable.update).toHaveBeenCalledTimes(2);
    expect(chainable.set).toHaveBeenLastCalledWith(
      expect.objectContaining({
        indexStatus: "ready",
      }),
    );
  });

  it("rolls back indexStatus to ready when priorIndexStatus is nullish and inngest.send fails", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: KB_ID, userId: "user-1", indexStatus: null },
    ]);
    chainable.limit.mockResolvedValueOnce([]);
    let whereCall = 0;
    chainable.where.mockImplementation(() => {
      whereCall++;
      if (whereCall === 4) return Promise.resolve([{ id: "doc-1" }]);
      return chainable;
    });
    sendMock.mockRejectedValueOnce(new Error("Inngest dispatch failed"));

    const result = await reindexKnowledgebase(KB_ID);
    expect(result.ok).toBe(false);
    expect(chainable.set).toHaveBeenLastCalledWith(
      expect.objectContaining({
        indexStatus: "ready",
      }),
    );
  });

  it("blocks reindex with CONFLICT when any document is currently processing", async () => {
    chainable.for.mockResolvedValueOnce([
      { id: KB_ID, userId: "user-1", indexStatus: "stale" },
    ]);
    chainable.limit.mockResolvedValueOnce([{ id: "doc-proc" }]);

    const result = await reindexKnowledgebase(KB_ID);
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "CONFLICT" }),
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("rejects invalid UUID with INVALID_INPUT before querying database", async () => {
    const result = await reindexKnowledgebase("not-a-uuid");
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(chainable.transaction).not.toHaveBeenCalled();
  });

  it("enforces RATE_LIMIT when checkRateLimit denies", async () => {
    const rateLimit = await import("@/lib/rate-limit");
    const spy = vi
      .spyOn(rateLimit, "checkRateLimit")
      .mockReturnValueOnce({ allowed: false, retryAfterSeconds: 20 });
    const result = await reindexKnowledgebase(KB_ID);
    spy.mockRestore();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("RATE_LIMIT");
  });
});

