import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/get-access", () => ({ getAccess: mockGetAccess }));

import { requireAccess } from "@/lib/permissions/require-access";

describe("requireAccess", () => {
  beforeEach(() => {
    mockGetAccess.mockReset();
  });

  it("fails NOT_FOUND when there is no access", async () => {
    mockGetAccess.mockResolvedValue(null);
    expect(await requireAccess("u1", "chat", "c1", "read")).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });

  it("fails FORBIDDEN when the role is too low", async () => {
    mockGetAccess.mockResolvedValue({ role: "viewer", ownerId: "u2" });
    expect(await requireAccess("u1", "chat", "c1", "use")).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
  });

  it("returns the access when the role suffices", async () => {
    const access = { role: "user", ownerId: "u2" };
    mockGetAccess.mockResolvedValue(access);
    expect(await requireAccess("u1", "chat", "c1", "use")).toEqual({
      ok: true,
      value: access,
    });
  });
});
