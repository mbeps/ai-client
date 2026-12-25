import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAccess = vi.hoisted(() => vi.fn());
const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "innerJoin", "where"]) {
    c[m] = vi.fn(() => c);
  }
  c.orderBy = vi.fn();
  return c;
});
vi.mock("@/drizzle/db", () => ({ db: chain }));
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

import { listShares } from "@/actions/sharing/list-shares";

describe("listShares", () => {
  beforeEach(() => vi.clearAllMocks());

  it("propagates an access failure", async () => {
    const error = { code: "FORBIDDEN", message: "Forbidden" };
    mockRequireAccess.mockResolvedValue({ ok: false, error });
    expect(await listShares({ kind: "chat", id: "c1" })).toEqual({
      ok: false,
      error,
    });
    expect(mockRequireAccess).toHaveBeenCalledWith("owner-1", "chat", "c1", "share");
  });

  it("returns grantees", async () => {
    const grantees = [
      { granteeId: "u2", name: "B", email: "b@x.com", role: "viewer" },
    ];
    mockRequireAccess.mockResolvedValue({ ok: true, value: {} });
    chain.orderBy.mockResolvedValue(grantees);
    expect(await listShares({ kind: "chat", id: "c1" })).toEqual({
      ok: true,
      value: grantees,
    });
  });

  it("rejects an unknown kind", async () => {
    await expect(
      listShares({ kind: "bogus" as "chat", id: "c1" }),
    ).rejects.toThrow();
  });
});
