import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

const dbSelectQueue = vi.hoisted(() => ({ queue: [] as unknown[][] }));

function createSelectChain(result: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "innerJoin", "leftJoin", "where", "groupBy"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (
    onFulfilled: (value: unknown[]) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
}

const dbMock = vi.hoisted(() => ({
  select: vi.fn(() => createSelectChain(dbSelectQueue.queue.shift() ?? [])),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

import { listStorageEntities } from "@/actions/settings/list-storage-entities";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";

describe("listStorageEntities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbSelectQueue.queue = [];
    requireSessionMock.mockResolvedValue({
      user: { id: "user-1", email: "test@example.com" },
    });
  });

  it("returns unauthorized when session is missing", async () => {
    requireSessionMock.mockRejectedValue(
      new AppException({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      }),
    );

    const res = await listStorageEntities();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UNAUTHORIZED);
    }
  });

  it("aggregates chats, projects, workflows, knowledge bases, and agents sorted by size", async () => {
    const now = new Date("2026-12-24T10:00:00.000Z");

    // Queue order matches Promise.all in list-storage-entities.ts:
    // 1. chats, 2. chatMessages, 3. chatAttachments,
    // 4. projects,
    // 5. workflows, 6. workflowRuns, 7. workflowRunAtts, 8. workflowChatAtts,
    // 9. kbs, 10. kbDocs,
    // 11. agents
    dbSelectQueue.queue = [
      [
        {
          id: "chat-1",
          title: "Budget Analysis",
          projectId: "proj-1",
          projectName: "Finance",
          agentId: "agent-1",
          updatedAt: now,
        },
        {
          id: "chat-2",
          title: "Quick Note",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: new Date("2026-12-23T10:00:00.000Z"),
        },
      ],
      [
        { chatId: "chat-1", count: 8 },
        { chatId: "chat-2", count: 2 },
      ],
      [{ chatId: "chat-1", fileCount: 2, bytes: "3000" }],
      [{ id: "proj-1", name: "Finance", updatedAt: now }],
      [{ id: "wf-1", name: "Daily Report", updatedAt: now }],
      [{ workflowId: "wf-1", count: 4 }],
      [{ workflowId: "wf-1", fileCount: 1, bytes: "1500" }],
      [{ workflowId: "wf-1", fileCount: 1, bytes: "500" }],
      [{ id: "kb-1", name: "Company Wiki", updatedAt: now }],
      [{ kbId: "kb-1", fileCount: 3, bytes: "5000" }],
      [{ id: "agent-1", name: "Researcher", updatedAt: now }],
    ];

    const res = await listStorageEntities({ sort: "size_desc" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.total).toBe(6);
    expect(res.value.items.map((i) => i.name)).toEqual([
      "Company Wiki",
      "Budget Analysis",
      "Finance",
      "Researcher",
      "Daily Report",
      "Quick Note",
    ]);

    const kb = res.value.items.find((i) => i.id === "kb-1");
    expect(kb?.deletesFiles).toBe(true);
    expect(kb?.bytes).toBe(5000);
    expect(kb?.secondaryLabel).toBe("3 documents");

    const wf = res.value.items.find((i) => i.id === "wf-1");
    expect(wf?.bytes).toBe(2000);
    expect(wf?.fileCount).toBe(2);
    expect(wf?.secondaryLabel).toBe("4 runs");
    expect(wf?.deletesFiles).toBe(true);

    const proj = res.value.items.find((i) => i.id === "proj-1");
    expect(proj?.bytes).toBe(3000);
    expect(proj?.deletesFiles).toBe(false);
    expect(proj?.secondaryLabel).toBe("1 chat");

    const agent = res.value.items.find((i) => i.id === "agent-1");
    expect(agent?.bytes).toBe(3000);
    expect(agent?.deletesFiles).toBe(false);

    const chat = res.value.items.find((i) => i.id === "chat-1");
    expect(chat?.subtitle).toBe("Finance");
    expect(chat?.secondaryLabel).toBe("8 messages");
    expect(chat?.deletesFiles).toBe(true);
  });

  it("filters by entity type and search query", async () => {
    const now = new Date("2026-12-24T10:00:00.000Z");

    // When type="chat": chats, chatMessages, chatAttachments run; rest are skipped
    dbSelectQueue.queue = [
      [
        {
          id: "chat-1",
          title: "Alpha Report",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: now,
        },
        {
          id: "chat-2",
          title: "Beta Notes",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: now,
        },
      ],
      [{ chatId: "chat-1", count: 1 }],
      [],
    ];

    const res = await listStorageEntities({
      type: "chat",
      sort: "name_asc",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.total).toBe(2);
    expect(res.value.items.map((i) => i.id)).toEqual(["chat-1", "chat-2"]);
    expect(res.value.items[0].type).toBe("chat");

    dbSelectQueue.queue = [
      [
        {
          id: "chat-1",
          title: "Alpha Report",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: now,
        },
        {
          id: "chat-2",
          title: "Beta Notes",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: now,
        },
      ],
      [{ chatId: "chat-1", count: 1 }],
      [],
    ];
    const searchRes = await listStorageEntities({
      type: "chat",
      search: "alpha",
      sort: "name_asc",
    });
    expect(searchRes.ok).toBe(true);
    if (searchRes.ok) {
      expect(searchRes.value.total).toBe(1);
      expect(searchRes.value.items[0].id).toBe("chat-1");
    }
  });

  it("handles empty fallbacks, null workflowIds, untitled chats, and newest/oldest sorting", async () => {
    const older = new Date("2026-12-20T10:00:00.000Z");
    const newer = new Date("2026-12-24T10:00:00.000Z");

    const buildQueue = () => [
      [
        {
          id: "chat-empty",
          title: null,
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: older,
        },
      ],
      [],
      [],
      [{ id: "proj-empty", name: "Empty Project", updatedAt: newer }],
      [{ id: "wf-empty", name: "Empty Workflow", updatedAt: older }],
      [],
      [{ workflowId: null, fileCount: 1, bytes: "100" }],
      [],
      [{ id: "kb-empty", name: "Empty KB", updatedAt: newer }],
      [],
      [{ id: "agent-empty", name: "Empty Agent", updatedAt: older }],
    ];

    dbSelectQueue.queue = buildQueue();
    const newestRes = await listStorageEntities({ sort: "newest" });
    expect(newestRes.ok).toBe(true);
    if (newestRes.ok) {
      expect(newestRes.value.items[0]?.updatedAt).toBe(newer.toISOString());
      expect(newestRes.value.items.find((i) => i.id === "chat-empty")?.name).toBe(
        "Untitled Chat",
      );
    }

    dbSelectQueue.queue = buildQueue();
    const oldestRes = await listStorageEntities({ sort: "oldest" });
    expect(oldestRes.ok).toBe(true);
    if (oldestRes.ok) {
      expect(oldestRes.value.items[0]?.updatedAt).toBe(older.toISOString());
    }

    dbSelectQueue.queue = buildQueue();
    const sizeTieRes = await listStorageEntities({ sort: "size_desc" });
    expect(sizeTieRes.ok).toBe(true);

    // Individual type filters
    dbSelectQueue.queue = [[], [], [{ id: "proj-1", name: "P", updatedAt: newer }]];
    expect((await listStorageEntities({ type: "project" })).ok).toBe(true);

    dbSelectQueue.queue = [[{ id: "wf-1", name: "W", updatedAt: newer }], [], [], []];
    expect((await listStorageEntities({ type: "workflow" })).ok).toBe(true);

    dbSelectQueue.queue = [[{ id: "kb-1", name: "K", updatedAt: newer }], []];
    expect((await listStorageEntities({ type: "knowledgebase" })).ok).toBe(true);

    dbSelectQueue.queue = [[], [], [{ id: "agent-1", name: "A", updatedAt: newer }]];
    expect((await listStorageEntities({ type: "agent" })).ok).toBe(true);

    // Direct call to compareEntities fallback branch via size_desc tie
    dbSelectQueue.queue = [
      [
        {
          id: "c-1",
          title: "C1",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: older,
        },
        {
          id: "c-2",
          title: "C2",
          projectId: null,
          projectName: null,
          agentId: null,
          updatedAt: newer,
        },
      ],
      [],
      [
        { chatId: "c-1", fileCount: 2, bytes: "100" },
        { chatId: "c-2", fileCount: 1, bytes: "100" },
        { chatId: "c-null", fileCount: null as unknown as number, bytes: "-5" },
      ],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
    ];
    expect((await listStorageEntities({ sort: "size_desc" })).ok).toBe(true);
  });
});
