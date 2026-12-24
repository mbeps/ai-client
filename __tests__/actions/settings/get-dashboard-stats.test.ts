import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

const dbSelectResults = vi.hoisted(() => ({ queue: [] as unknown[][] }));

const createQueryChain = (result: unknown[]) => {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "innerJoin", "where", "groupBy", "orderBy"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (
    onFulfilled: (value: unknown[]) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return chain;
};

const dbMock = vi.hoisted(() => ({
  select: vi.fn(() => createQueryChain(dbSelectResults.queue.shift() ?? [])),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

import { getDashboardStats } from "@/actions/settings/get-dashboard-stats";
import { ERROR_CODE } from "@/lib/error/error-code";
import { AppException } from "@/lib/error/app-exception";

describe("getDashboardStats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00.000Z"));
    dbSelectResults.queue = [];
    requireSessionMock.mockResolvedValue({
      user: { id: "user-1", email: "test@example.com" },
      session: { id: "sess-1" },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns unauthorized error when session is missing", async () => {
    requireSessionMock.mockRejectedValueOnce(
      new AppException({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      }),
    );

    const res = await getDashboardStats();

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.UNAUTHORIZED);
    }
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("defaults all counts and totals to 0 for a brand-new user", async () => {
    // 5 parallel queries return empty arrays (1 scalar summary + 3 GROUP BY + 1 activity)
    dbSelectResults.queue = Array.from({ length: 5 }, () => []);

    const res = await getDashboardStats();

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(dbMock.select).toHaveBeenCalledTimes(5);
    expect(res.value.workspace).toEqual({
      chats: 0,
      messages: 0,
      projects: 0,
      agents: 0,
      knowledgebases: 0,
      workflows: 0,
    });
    expect(res.value.config).toEqual({
      providers: { total: 0, enabled: 0 },
      models: { total: 0, enabled: 0 },
      prompts: 0,
      skills: { total: 0, enabled: 0 },
      memories: 0,
      connectors: { total: 0, enabled: 0 },
    });
    expect(res.value.attachments).toEqual({ count: 0, bytes: 0 });
    expect(res.value.kbDocuments).toEqual({
      total: 0,
      bytes: 0,
      chunks: 0,
      tokens: 0,
      byStatus: {
        pending: 0,
        processing: 0,
        ready: 0,
        failed: 0,
      },
    });
    expect(res.value.workflowRuns).toEqual({
      pending: 0,
      running: 0,
      awaiting_review: 0,
      awaiting_tool_approval: 0,
      completed: 0,
      failed: 0,
    });
    expect(res.value.workflowTranslations).toEqual({
      pending: 0,
      translating: 0,
      completed: 0,
      failed: 0,
    });
    expect(res.value.chatActivity30d).toHaveLength(30);
    expect(res.value.chatActivity30d[0]).toEqual({
      date: "2026-11-23",
      count: 0,
    });
    expect(res.value.chatActivity30d[29]).toEqual({
      date: "2026-12-22",
      count: 0,
    });
  });

  it("coerces string aggregates, sums owned and installed connectors, ignores prototype keys, and backfills 30-day series", async () => {
    dbSelectResults.queue = [
      [
        {
          chats: "12",
          messages: "145",
          projects: "3",
          agents: "4",
          knowledgebases: "2",
          workflows: "5",
          providersTotal: "3",
          providersEnabled: "2",
          modelsTotal: "10",
          modelsEnabled: "7",
          prompts: "8",
          skillsTotal: "6",
          skillsEnabled: "5",
          memories: "14",
          ownedMcpTotal: "4",
          ownedMcpEnabled: "3",
          installedMcpTotal: "2",
          installedMcpEnabled: "1",
          attachmentsCount: "9",
          attachmentsBytes: "2048",
        },
      ], // consolidated scalar summary
      [
        { status: "ready", count: "5", bytes: "4096", chunks: "120", tokens: "15000" },
        { status: "failed", count: "1", bytes: "512", chunks: "0", tokens: "0" },
        { status: "unknown_status", count: "99", bytes: "100", chunks: "1", tokens: "2" },
        { status: "toString", count: "7", bytes: "0", chunks: "0", tokens: "0" },
      ], // kbDocument grouped by status
      [
        { status: "completed", count: "7" },
        { status: "awaiting_review", count: "2" },
        { status: "unknown_run_status", count: "5" },
        { status: "toString", count: "9" },
      ], // workflowRun grouped by status
      [
        { status: "completed", count: "4" },
        { status: "translating", count: "1" },
        { status: "constructor", count: "3" },
      ], // workflowTranslation grouped by status
      [
        { day: new Date("2026-12-20T00:00:00.000Z"), count: "3" },
        { day: "2026-12-22", count: "5" },
      ], // chatActivity30d
    ];

    const res = await getDashboardStats();

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(dbMock.select).toHaveBeenCalledTimes(5);
    expect(res.value.workspace).toEqual({
      chats: 12,
      messages: 145,
      projects: 3,
      agents: 4,
      knowledgebases: 2,
      workflows: 5,
    });
    expect(res.value.config).toEqual({
      providers: { total: 3, enabled: 2 },
      models: { total: 10, enabled: 7 },
      prompts: 8,
      skills: { total: 6, enabled: 5 },
      memories: 14,
      connectors: { total: 6, enabled: 4 },
    });
    expect(res.value.attachments).toEqual({ count: 9, bytes: 2048 });
    expect(res.value.kbDocuments).toEqual({
      total: 112,
      bytes: 4708,
      chunks: 121,
      tokens: 15002,
      byStatus: {
        pending: 0,
        processing: 0,
        ready: 5,
        failed: 1,
      },
    });
    expect(Object.hasOwn(res.value.kbDocuments.byStatus, "toString")).toBe(false);
    expect(res.value.workflowRuns).toEqual({
      pending: 0,
      running: 0,
      awaiting_review: 2,
      awaiting_tool_approval: 0,
      completed: 7,
      failed: 0,
    });
    expect(Object.hasOwn(res.value.workflowRuns, "toString")).toBe(false);
    expect(res.value.workflowTranslations).toEqual({
      pending: 0,
      translating: 1,
      completed: 4,
      failed: 0,
    });
    expect(Object.hasOwn(res.value.workflowTranslations, "constructor")).toBe(false);
    expect(res.value.chatActivity30d).toHaveLength(30);
    expect(res.value.chatActivity30d.find((d) => d.date === "2026-12-20")).toEqual({
      date: "2026-12-20",
      count: 3,
    });
    expect(res.value.chatActivity30d.find((d) => d.date === "2026-12-21")).toEqual({
      date: "2026-12-21",
      count: 0,
    });
    expect(res.value.chatActivity30d.find((d) => d.date === "2026-12-22")).toEqual({
      date: "2026-12-22",
      count: 5,
    });
  });

  it("handles null and non-finite SUM/COUNT results gracefully", async () => {
    dbSelectResults.queue = [
      [
        {
          chats: "not-a-number",
          messages: null,
          projects: null,
          agents: null,
          knowledgebases: null,
          workflows: null,
          providersTotal: null,
          providersEnabled: null,
          modelsTotal: null,
          modelsEnabled: null,
          prompts: null,
          skillsTotal: null,
          skillsEnabled: null,
          memories: null,
          ownedMcpTotal: null,
          ownedMcpEnabled: null,
          installedMcpTotal: null,
          installedMcpEnabled: null,
          attachmentsCount: null,
          attachmentsBytes: null,
        },
      ],
      [{ status: "pending", count: null, bytes: null, chunks: null, tokens: null }],
      [],
      [],
      [],
    ];

    const res = await getDashboardStats();
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.attachments).toEqual({ count: 0, bytes: 0 });
    expect(res.value.kbDocuments).toEqual({
      total: 0,
      bytes: 0,
      chunks: 0,
      tokens: 0,
      byStatus: { pending: 0, processing: 0, ready: 0, failed: 0 },
    });
  });
});
