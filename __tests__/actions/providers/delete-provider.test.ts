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
  for (const m of ["select", "from", "where", "delete", "returning"]) {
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
import { deleteProvider } from "@/actions/providers/delete-provider";
import { ERROR_CODE } from "@/lib/error/error-code";

const PROV_ID = "11111111-1111-4111-8111-111111111111";

describe("deleteProvider action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.delete.mockReturnValue(chainable);
    chainable.where.mockReset().mockReturnValue(chainable);
    chainable.transaction.mockImplementation(
      async (cb: (tx: typeof chainable) => Promise<unknown>) => cb(chainable),
    );
    chainable.returning.mockReset().mockResolvedValue([{ id: PROV_ID }]);
    unbindDeletedModelRefsMock.mockResolvedValue(undefined);
  });

  it("returns INVALID_INPUT for non-UUID providerId", async () => {
    const res = await deleteProvider("not-a-uuid");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.transaction).not.toHaveBeenCalled();
  });

  it("deletes user provider and unbinds snapshotted models inside transaction", async () => {
    chainable.where
      .mockResolvedValueOnce([{ id: "m-1", modelId: "gpt-4o" }])
      .mockReturnValueOnce(chainable);
    chainable.returning.mockResolvedValueOnce([{ id: PROV_ID }]);

    const res = await deleteProvider(PROV_ID);
    expect(res).toEqual({ ok: true, value: undefined });
    expect(chainable.transaction).toHaveBeenCalled();
    expect(unbindDeletedModelRefsMock).toHaveBeenCalledWith(
      chainable,
      "user-1",
      [{ id: "m-1", modelId: "gpt-4o" }],
    );
  });

  it("throws NotFound if provider does not exist", async () => {
    chainable.where
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(chainable);
    chainable.returning.mockResolvedValueOnce([]);

    const res = await deleteProvider(PROV_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
    expect(unbindDeletedModelRefsMock).not.toHaveBeenCalled();
  });
});
