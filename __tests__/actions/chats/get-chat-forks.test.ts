import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";

const { mockRequireSession, mockRequireAccess, mockSelect } = vi.hoisted(() => ({
  mockRequireSession: vi.fn(),
  mockRequireAccess: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: vi.fn(() => undefined),
}));
vi.mock("@/drizzle/db", () => ({
  db: { select: mockSelect },
}));

import { getChatForks } from "@/actions/chats/get-chat-forks";

const CHAT_ID = "11111111-1111-4111-8111-111111111111";

function mockQuerySequence(sourceRows: unknown[], groupRows: unknown[] = []) {
  let call = 0;
  mockSelect.mockImplementation(() => {
    call += 1;
    if (call === 1) {
      return {
        from: vi.fn(() => ({
          where: vi.fn(() => Promise.resolve(sourceRows)),
        })),
      };
    }
    return {
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn(() => Promise.resolve(groupRows)),
          })),
        })),
      })),
    };
  });
}

describe("getChatForks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
  });

  it("returns INVALID_INPUT for invalid UUID", async () => {
    const res = await getChatForks("bad-id");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
  });

  it("returns access error when caller cannot read the chat", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    const res = await getChatForks(CHAT_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("returns NOT_FOUND when chat does not exist", async () => {
    mockQuerySequence([]);
    const res = await getChatForks(CHAT_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("returns empty array for workflow chats", async () => {
    mockQuerySequence([{ id: CHAT_ID, workflowId: "wf-1", forkGroupId: null }]);
    const res = await getChatForks(CHAT_ID);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual([]);
  });

  it("returns single node when forkGroupId is null", async () => {
    const node = {
      id: CHAT_ID,
      title: "Solo",
      projectId: null,
      agentId: null,
      forkedFromChatId: null,
      forkedFromMessageId: null,
      forkGroupId: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };
    mockQuerySequence([{ ...node, workflowId: null }]);

    const res = await getChatForks(CHAT_ID);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual([node]);
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it("fetches all chats sharing forkGroupId", async () => {
    const groupNodes = [
      {
        id: CHAT_ID,
        title: "Root",
        projectId: null,
        agentId: null,
        forkedFromChatId: null,
        forkedFromMessageId: null,
        forkGroupId: "grp-1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        id: "child-1",
        title: "Root (Fork)",
        projectId: null,
        agentId: null,
        forkedFromChatId: CHAT_ID,
        forkedFromMessageId: "msg-1",
        forkGroupId: "grp-1",
        createdAt: new Date("2026-01-01T01:00:00Z"),
        updatedAt: new Date("2026-01-01T01:00:00Z"),
      },
    ];
    mockQuerySequence([{ ...groupNodes[0], workflowId: null }], groupNodes);

    const res = await getChatForks(CHAT_ID);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual(groupNodes);
    expect(mockSelect).toHaveBeenCalledTimes(2);
  });
});
