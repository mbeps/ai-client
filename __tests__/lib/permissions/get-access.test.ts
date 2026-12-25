import { beforeEach, describe, expect, it, vi } from "vitest";

const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "leftJoin", "where"]) {
    c[m] = vi.fn(() => c);
  }
  c.limit = vi.fn();
  return c;
});
vi.mock("@/drizzle/db", () => ({ db: chain }));

import { getAccess } from "@/lib/permissions/get-access";

describe("getAccess", () => {
  beforeEach(() => {
    chain.limit.mockReset();
  });

  it("returns null when the resource does not exist", async () => {
    chain.limit.mockResolvedValue([]);
    expect(await getAccess("u1", "chat", "c1")).toBeNull();
  });

  it("returns owner when the user owns the resource", async () => {
    chain.limit.mockResolvedValue([{ ownerId: "u1", role: null }]);
    expect(await getAccess("u1", "chat", "c1")).toEqual({
      role: "owner",
      ownerId: "u1",
    });
  });

  it("returns the granted role for a grantee", async () => {
    chain.limit.mockResolvedValue([{ ownerId: "u2", role: "editor" }]);
    expect(await getAccess("u1", "project", "p1")).toEqual({
      role: "editor",
      ownerId: "u2",
    });
  });

  it("returns null when the user has no grant", async () => {
    chain.limit.mockResolvedValue([{ ownerId: "u2", role: null }]);
    expect(await getAccess("u1", "agent", "a1")).toBeNull();
  });
});
