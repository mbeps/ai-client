import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireOwnedKb } from "@/lib/rag/require-owned-kb";

const where = vi.hoisted(() => vi.fn());
vi.mock("@/drizzle/db", () => ({
  db: { select: () => ({ from: () => ({ where }) }) },
}));

describe("requireOwnedKb", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the owned knowledge base", async () => {
    const kb = { id: "kb1", userId: "user1" };
    where.mockResolvedValueOnce([kb]);
    expect(await requireOwnedKb("kb1", "user1")).toEqual({ ok: true, value: kb });
    expect(where).toHaveBeenCalledOnce();
  });

  it("returns not found when no owned knowledge base matches", async () => {
    where.mockResolvedValueOnce([]);
    expect(await requireOwnedKb("kb1", "other-user")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND" }),
    });
  });
});
