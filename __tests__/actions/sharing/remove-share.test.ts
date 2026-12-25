import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAccess = vi.hoisted(() => vi.fn());
const defineActionOptions = vi.hoisted(() => ({ current: undefined as unknown }));
const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["delete", "where"]) {
    c[m] = vi.fn(() => c);
  }
  c.returning = vi.fn();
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
  defineAction: (handler: (...a: unknown[]) => unknown, options: unknown) => {
    defineActionOptions.current = options;
    return handler;
  },
}));
vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { removeShare } from "@/actions/sharing/remove-share";

const revoke = { kind: "skill", id: "s1", granteeId: "u2" } as const;
const leave = { kind: "skill", id: "s1", granteeId: "owner-1" } as const;

describe("removeShare", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAccess.mockResolvedValue({ ok: true, value: {} });
    chain.returning.mockResolvedValue([{ id: "g1" }]);
  });

  it("stays available when storage is full so users can leave a share", () => {
    expect(defineActionOptions.current).toEqual({
      allowWhenStorageFull: true,
    });
  });

  it("requires share access to revoke someone else", async () => {
    const error = { code: "FORBIDDEN", message: "Forbidden" };
    mockRequireAccess.mockResolvedValue({ ok: false, error });
    expect(await removeShare(revoke)).toEqual({ ok: false, error });
    expect(chain.delete).not.toHaveBeenCalled();
  });

  it("lets the owner revoke a grantee", async () => {
    expect(await removeShare(revoke)).toEqual({ ok: true, value: null });
    expect(mockRequireAccess).toHaveBeenCalledWith("owner-1", "skill", "s1", "share");
  });

  it("lets a grantee remove their own grant without share access", async () => {
    expect(await removeShare(leave)).toEqual({ ok: true, value: null });
    expect(mockRequireAccess).not.toHaveBeenCalled();
  });

  it("fails NOT_FOUND when no grant was removed", async () => {
    chain.returning.mockResolvedValue([]);
    expect(await removeShare(leave)).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });
});
