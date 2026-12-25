import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAccess = vi.hoisted(() => vi.fn());
const mockCheckRateLimit = vi.hoisted(() => vi.fn());
const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "insert", "values"]) {
    c[m] = vi.fn(() => c);
  }
  c.where = vi.fn(() => c);
  c.limit = vi.fn();
  c.onConflictDoUpdate = vi.fn();
  return c;
});
vi.mock("@/drizzle/db", () => ({ db: chain }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({ user: { id: "owner-1" } }),
}));
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));
vi.mock("@/lib/factories/define-action", () => ({
  defineAction: (handler: (...a: unknown[]) => unknown) => handler,
}));
vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { addShare } from "@/actions/sharing/add-share";

const input = {
  kind: "project",
  id: "p1",
  email: "  Bob@Example.COM ",
  role: "editor",
} as const;

describe("addShare", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAccess.mockResolvedValue({ ok: true, value: {} });
    mockCheckRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
  });

  it("propagates an access failure without touching the database", async () => {
    const error = { code: "NOT_FOUND", message: "Not Found" };
    mockRequireAccess.mockResolvedValue({ ok: false, error });
    expect(await addShare(input)).toEqual({ ok: false, error });
    expect(chain.select).not.toHaveBeenCalled();
  });

  it("is rate limited", async () => {
    mockCheckRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 7 });
    expect(await addShare(input)).toEqual({
      ok: false,
      error: {
        code: "RATE_LIMIT",
        message: "Too many share requests. Retry in 7s.",
        retryAfterSeconds: 7,
      },
    });
    expect(mockCheckRateLimit).toHaveBeenCalledWith("share:owner-1", 20);
  });

  it("fails NOT_FOUND for an unknown email", async () => {
    chain.limit.mockResolvedValue([]);
    expect(await addShare(input)).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "No User Found" },
    });
  });

  it("rejects sharing with yourself", async () => {
    chain.limit.mockResolvedValue([
      { id: "owner-1", name: "Me", email: "bob@example.com" },
    ]);
    expect(await addShare(input)).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Cannot Share With Yourself" },
    });
  });

  it("upserts the grant for the normalised email", async () => {
    chain.limit.mockResolvedValue([
      { id: "u2", name: "Bob", email: "bob@example.com" },
    ]);
    chain.onConflictDoUpdate.mockResolvedValue(undefined);

    expect(await addShare(input)).toEqual({
      ok: true,
      value: {
        granteeId: "u2",
        name: "Bob",
        email: "bob@example.com",
        role: "editor",
      },
    });
    expect(chain.values).toHaveBeenCalledWith({
      resourceId: "p1",
      granteeId: "u2",
      role: "editor",
    });
    expect(chain.onConflictDoUpdate).toHaveBeenCalledOnce();
  });

  it("rejects an invalid email", async () => {
    await expect(addShare({ ...input, email: "nope" })).rejects.toThrow();
  });
});
