import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAccess = vi.hoisted(() => vi.fn());
const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["update", "set", "where"]) {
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
  defineAction: (handler: (...a: unknown[]) => unknown) => handler,
}));
vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { updateShareRole } from "@/actions/sharing/update-share-role";

const input = { kind: "agent", id: "a1", granteeId: "u2", role: "user" } as const;

describe("updateShareRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAccess.mockResolvedValue({ ok: true, value: {} });
  });

  it("propagates an access failure", async () => {
    const error = { code: "FORBIDDEN", message: "Forbidden" };
    mockRequireAccess.mockResolvedValue({ ok: false, error });
    expect(await updateShareRole(input)).toEqual({ ok: false, error });
    expect(chain.update).not.toHaveBeenCalled();
  });

  it("fails NOT_FOUND when the grantee has no grant", async () => {
    chain.returning.mockResolvedValue([]);
    expect(await updateShareRole(input)).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });

  it("returns the updated grant", async () => {
    chain.returning.mockResolvedValue([{ granteeId: "u2", role: "user" }]);
    expect(await updateShareRole(input)).toEqual({
      ok: true,
      value: { granteeId: "u2", role: "user" },
    });
  });
});
