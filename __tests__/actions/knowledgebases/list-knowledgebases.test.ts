import { beforeEach, describe, expect, it, vi } from "vitest";
import { listKnowledgebases } from "@/actions/knowledgebases/list-knowledgebases";

const mockRequireSession = vi.hoisted(() => vi.fn());
const mockOrderBy = vi.hoisted(() => vi.fn());
const mockGroupBy = vi.hoisted(() => vi.fn(() => ({ orderBy: mockOrderBy })));
const mockWhere = vi.hoisted(() => vi.fn(() => ({ groupBy: mockGroupBy })));
const mockLeftJoin = vi.hoisted(() => vi.fn(() => ({ where: mockWhere })));
const mockFrom = vi.hoisted(() => vi.fn(() => ({ leftJoin: mockLeftJoin })));
const mockSelect = vi.hoisted(() => vi.fn(() => ({ from: mockFrom })));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
  },
}));

describe("listKnowledgebases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("returns knowledgebases with aggregated documentCount and storageBytes", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const mockRows = [
      {
        id: "kb-1",
        userId: "user-1",
        name: "Docs",
        description: "Engineering docs",
        metadataModelId: null,
        indexStatus: "ready" as const,
        lastIndexedAt: null,
        createdAt: now,
        updatedAt: now,
        documentCount: 2,
        storageBytes: 2_621_440,
      },
      {
        id: "kb-2",
        userId: "user-1",
        name: "Empty KB",
        description: null,
        metadataModelId: null,
        indexStatus: "ready" as const,
        lastIndexedAt: null,
        createdAt: now,
        updatedAt: now,
        documentCount: 0,
        storageBytes: 0,
      },
    ];
    mockOrderBy.mockResolvedValueOnce(mockRows);

    const result = await listKnowledgebases();

    expect(result).toEqual({ ok: true, value: mockRows });
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockLeftJoin).toHaveBeenCalledTimes(1);
    expect(mockGroupBy).toHaveBeenCalledTimes(1);
  });

  it("returns failure result when session check throws", async () => {
    mockRequireSession.mockRejectedValueOnce(new Error("Unauthorized"));

    const result = await listKnowledgebases();

    expect(result.ok).toBe(false);
  });
});
