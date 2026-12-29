import { AppException } from "@/lib/error/app-exception";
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
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: vi.fn(() => true),
}));
const mockListSharedRows = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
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

  it("attaches shared access metadata to rows shared with the user", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const sharedKb = {
      id: "kb-shared",
      userId: "owner-1",
      name: "Shared KB",
      description: null,
      metadataModelId: null,
      indexStatus: "ready" as const,
      lastIndexedAt: null,
      createdAt: now,
      updatedAt: now,
      documentCount: 1,
      storageBytes: 100,
    };
    const access = {
      role: "editor" as const,
      ownerId: "owner-1",
      ownerName: "Alex",
    };
    mockOrderBy.mockResolvedValueOnce([sharedKb]);
    mockListSharedRows.mockResolvedValueOnce([
      { entity: sharedKb, access },
    ]);

    const result = await listKnowledgebases();
    expect(result).toEqual({ ok: true, value: [{ ...sharedKb, access }] });
  });

  it("returns failure result when session check throws", async () => {
    mockRequireSession.mockRejectedValueOnce(new AppException({ code: "UNAUTHORIZED", message: "Unauthorized" }));

    const result = await listKnowledgebases();

    expect(result.ok).toBe(false);
  });
});
