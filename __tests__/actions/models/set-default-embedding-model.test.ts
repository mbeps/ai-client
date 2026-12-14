const mockEnv = vi.hoisted(() => ({
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "test-secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  NODE_ENV: "test",
  RAG_MODE: "hybrid" as "hybrid" | "vector" | "file_read",
}));

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "innerJoin", "where", "limit", "insert", "values", "onConflictDoUpdate", "update", "set", "transaction"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { setDefaultEmbeddingModel } from "@/actions/models/set-default-embedding-model";
import { ERROR_CODE } from "@/lib/error/error-code";

const MODEL_ID = "11111111-1111-4111-8111-111111111111";

describe("setDefaultEmbeddingModel action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.RAG_MODE = "hybrid";
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.innerJoin.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(async (cb: (tx: any) => any) => cb(chainable));
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockResolvedValue(undefined);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
  });

  it("returns INVALID_INPUT for non-UUID model ID", async () => {
    const res = await setDefaultEmbeddingModel("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("throws NotFound if model does not exist or lacks embedding capability", async () => {
    chainable.limit.mockResolvedValueOnce([]);

    const res = await setDefaultEmbeddingModel(MODEL_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("sets default embedding model successfully and marks KBs stale in hybrid mode", async () => {
    chainable.limit.mockResolvedValueOnce([{ id: MODEL_ID }]);
    chainable.where
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([{ defaultEmbeddingModelId: "old-model" }]);

    const res = await setDefaultEmbeddingModel(MODEL_ID);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.insert).toHaveBeenCalled();
    expect(chainable.update).toHaveBeenCalled();
  });

  it("skips marking knowledgebases stale when RAG_MODE is file_read", async () => {
    mockEnv.RAG_MODE = "file_read";
    chainable.limit.mockResolvedValueOnce([{ id: MODEL_ID }]);
    chainable.where
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([{ defaultEmbeddingModelId: "old-model" }]);

    const res = await setDefaultEmbeddingModel(MODEL_ID);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.insert).toHaveBeenCalled();
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("does not mark knowledgebases stale when defaultEmbeddingModelId is unchanged", async () => {
    mockEnv.RAG_MODE = "hybrid";
    chainable.limit.mockResolvedValueOnce([{ id: MODEL_ID }]);
    chainable.where
      .mockReturnValueOnce(chainable)
      .mockResolvedValueOnce([{ defaultEmbeddingModelId: MODEL_ID }]);

    const res = await setDefaultEmbeddingModel(MODEL_ID);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.update).not.toHaveBeenCalled();
  });
});
