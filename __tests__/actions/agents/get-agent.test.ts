import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireSession, mockRequireAccess, mockSelect } = vi.hoisted(
  () => ({
    mockRequireSession: vi.fn(),
    mockRequireAccess: vi.fn(),
    mockSelect: vi.fn(),
  }),
);

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
  },
}));

vi.mock("@/lib/factories/define-action", () => ({
  defineAction: (fn: unknown) => fn,
}));

import { getAgent } from "@/actions/agents/get-agent";

function mockDbReturning(rows: unknown[]) {
  mockSelect.mockReturnValueOnce({
    from: () => ({
      where: vi.fn().mockResolvedValueOnce(rows),
    }),
  });
}

describe("getAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("returns NOT_FOUND when requireAccess denies access", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
    const res = await getAgent("agent-1");
    expect(res).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });

  it("returns NOT_FOUND when agent row does not exist", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockDbReturning([]);
    const res = await getAgent("agent-1");
    expect(res).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });
  });

  it("returns owner row without access metadata", async () => {
    const row = { id: "agent-1", userId: "user-1", name: "Mine" };
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockDbReturning([row]);
    const res = await getAgent("agent-1");
    expect(res).toEqual({ ok: true, value: row });
  });

  it("returns shared row with access metadata for non-owner", async () => {
    const row = { id: "agent-2", userId: "owner-1", name: "Shared" };
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "editor", ownerId: "owner-1" },
    });
    mockDbReturning([row]);
    const res = await getAgent("agent-2");
    expect(res).toEqual({
      ok: true,
      value: {
        ...row,
        access: { role: "editor", ownerId: "owner-1", ownerName: "" },
      },
    });
  });
});
