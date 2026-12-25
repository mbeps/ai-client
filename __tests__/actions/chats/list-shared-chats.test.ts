import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireSession, mockListSharedRows } = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockListSharedRows: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
}));

import { listSharedChats } from "@/actions/chats/list-shared-chats";

describe("listSharedChats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-b" } });
  });

  it("returns shared non-workflow chats sorted by updatedAt descending with access metadata", async () => {
    const older = new Date("2026-01-01T00:00:00Z");
    const newer = new Date("2026-01-02T00:00:00Z");
    mockListSharedRows.mockResolvedValueOnce([
      {
        entity: {
          id: "chat-old",
          userId: "user-a",
          title: "Older",
          workflowId: null,
          updatedAt: older,
        },
        access: { role: "viewer", ownerId: "user-a", ownerName: "Alice" },
      },
      {
        entity: {
          id: "chat-wf",
          userId: "user-a",
          title: "Workflow Builder",
          workflowId: "wf-1",
          updatedAt: newer,
        },
        access: { role: "editor", ownerId: "user-a", ownerName: "Alice" },
      },
      {
        entity: {
          id: "chat-new",
          userId: "user-a",
          title: "Newer",
          workflowId: null,
          updatedAt: newer,
        },
        access: { role: "user", ownerId: "user-a", ownerName: "Alice" },
      },
    ]);

    const res = await listSharedChats();

    expect(mockListSharedRows).toHaveBeenCalledWith("chat", "user-b");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.map((c) => c.id)).toEqual(["chat-new", "chat-old"]);
      expect(res.value[0].access).toEqual({
        role: "user",
        ownerId: "user-a",
        ownerName: "Alice",
      });
    }
  });
});
