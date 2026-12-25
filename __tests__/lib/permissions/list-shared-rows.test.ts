import { describe, expect, it, vi } from "vitest";

const chain = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "innerJoin"]) {
    c[m] = vi.fn(() => c);
  }
  c.where = vi.fn();
  return c;
});
vi.mock("@/drizzle/db", () => ({ db: chain }));

import { listSharedRows } from "@/lib/permissions/list-shared-rows";

describe("listSharedRows", () => {
  it("pairs each shared entity with the caller's access", async () => {
    chain.where.mockResolvedValue([
      {
        entity: { id: "p1", userId: "owner-1" },
        role: "user",
        ownerName: "Alex",
      },
    ]);

    expect(await listSharedRows("project", "u1")).toEqual([
      {
        entity: { id: "p1", userId: "owner-1" },
        access: { role: "user", ownerId: "owner-1", ownerName: "Alex" },
      },
    ]);
  });

  it("returns an empty list when nothing is shared", async () => {
    chain.where.mockResolvedValue([]);
    expect(await listSharedRows("chat", "u1")).toEqual([]);
  });
});
