vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const unbindDeletedModelRefsMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/unbind-array-refs/unbind-deleted-model-refs", () => ({
  unbindDeletedModelRefs: unbindDeletedModelRefsMock,
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "where",
    "delete",
    "update",
    "set",
    "returning",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.transaction = vi.fn(async (cb: (tx: typeof c) => Promise<unknown>) =>
    cb(c),
  );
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
import { deleteModel } from "@/actions/models/delete-model";

describe("deleteModel action", () => {
  const MODEL_ID = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
    chainable.returning.mockResolvedValue([
      { id: MODEL_ID, modelId: "gpt-4o" },
    ]);
    unbindDeletedModelRefsMock.mockResolvedValue(undefined);
  });

  it("deletes model owned by user and unbinds deleted model refs", async () => {
    const res = await deleteModel(MODEL_ID);
    expect(res).toEqual({ ok: true, value: { deletedCount: 1 } });
    expect(chainable.delete).toHaveBeenCalled();
    expect(unbindDeletedModelRefsMock).toHaveBeenCalledWith(
      chainable,
      "user-1",
      [{ id: MODEL_ID, modelId: "gpt-4o" }],
    );
  });

  it("returns deletedCount 0 for empty id array", async () => {
    const res = await deleteModel([]);
    expect(res).toEqual({ ok: true, value: { deletedCount: 0 } });
    expect(chainable.delete).not.toHaveBeenCalled();
    expect(unbindDeletedModelRefsMock).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT for non-UUID model ID", async () => {
    const res = await deleteModel("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
    expect(chainable.delete).not.toHaveBeenCalled();
  });

  it("deletes 250 valid UUIDs in a single batch", async () => {
    const ids = Array.from(
      { length: 250 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    chainable.returning.mockResolvedValueOnce(
      ids.map((id, i) => ({ id, modelId: `m-${i}` })),
    );

    const res = await deleteModel(ids);
    expect(res).toEqual({ ok: true, value: { deletedCount: 250 } });
    expect(chainable.delete).toHaveBeenCalledTimes(1);
  });

  it("returns INVALID_INPUT when batch exceeds 1000 IDs", async () => {
    const ids = Array.from(
      { length: 1001 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );

    const res = await deleteModel(ids);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
    expect(chainable.delete).not.toHaveBeenCalled();
  });

  it("rejects deletion if model does not exist or belongs to another user", async () => {
    chainable.returning.mockResolvedValueOnce([]);

    const res = await deleteModel(MODEL_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
    expect(unbindDeletedModelRefsMock).not.toHaveBeenCalled();
  });
});
