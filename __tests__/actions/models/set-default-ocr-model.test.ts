vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "innerJoin",
    "where",
    "limit",
    "insert",
    "values",
    "onConflictDoUpdate",
  ]) {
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
import { setDefaultOcrModel } from "@/actions/models/set-default-ocr-model";
import { ERROR_CODE } from "@/lib/error/error-code";

const MODEL_ID = "11111111-1111-4111-8111-111111111111";

describe("setDefaultOcrModel action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.innerJoin.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
    chainable.onConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("returns INVALID_INPUT for non-UUID model ID", async () => {
    const res = await setDefaultOcrModel("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("returns Not Found if non-null modelId does not exist or lacks chat capability", async () => {
    chainable.limit.mockResolvedValueOnce([]);

    const res = await setDefaultOcrModel(MODEL_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("sets default OCR model successfully for an owned chat-capable model", async () => {
    chainable.limit.mockResolvedValueOnce([{ id: MODEL_ID }]);

    const res = await setDefaultOcrModel(MODEL_ID);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.values).toHaveBeenCalledWith({
      userId: "user-1",
      defaultOcrModelId: MODEL_ID,
    });
  });

  it("clears default OCR model to null without querying models", async () => {
    const res = await setDefaultOcrModel(null);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.select).not.toHaveBeenCalled();
    expect(chainable.values).toHaveBeenCalledWith({
      userId: "user-1",
      defaultOcrModelId: null,
    });
  });
});
