import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockLog,
  mockInngestSend,
  mockInngestCreateFunction,
  mockSelectFor,
  mockInsertReturning,
  mockUpdateWhere,
  mockUpdateSet,
  mockDb,
} = vi.hoisted(() => {
  const mockLog = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  const mockInngestSend = vi.fn();
  const mockInngestCreateFunction = vi.fn(
    (config: Record<string, unknown>, handler: unknown) => ({
      config,
      handler,
    }),
  );
  const mockSelectFor = vi.fn();
  const mockSelectLimit = vi.fn(() => ({ for: mockSelectFor }));
  const mockSelectOrderBy = vi.fn(() => ({ limit: mockSelectLimit }));
  const mockSelectWhere = vi.fn(() => ({ orderBy: mockSelectOrderBy }));
  const mockSelectInnerJoin = vi.fn(() => ({ where: mockSelectWhere }));
  const mockSelectFrom = vi.fn(() => ({ innerJoin: mockSelectInnerJoin }));

  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi.fn(() => ({ returning: mockInsertReturning }));

  const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));

  const mockDb = {
    select: vi.fn(() => ({ from: mockSelectFrom })),
    insert: vi.fn(() => ({ values: mockInsertValues })),
    update: vi.fn(() => ({ set: mockUpdateSet })),
    transaction: vi.fn(async (cb: (tx: typeof mockDb) => Promise<unknown>) =>
      cb(mockDb),
    ),
  };

  return {
    mockLog,
    mockInngestSend,
    mockInngestCreateFunction,
    mockSelectFor,
    mockInsertReturning,
    mockUpdateWhere,
    mockUpdateSet,
    mockDb,
  };
});

vi.mock("@/drizzle/db", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));
const { mockGetMaxStorageBytes, mockFullStorageUserIdsSql } = vi.hoisted(
  () => ({
    mockGetMaxStorageBytes: vi.fn<() => number | null>().mockReturnValue(null),
    mockFullStorageUserIdsSql: vi.fn((maxBytes: number) => ({
      maxBytes,
    })),
  }),
);
vi.mock("@/lib/storage/storage-quota", () => ({
  getMaxStorageBytes: mockGetMaxStorageBytes,
  fullStorageUserIdsSql: mockFullStorageUserIdsSql,
}));
vi.mock("@/lib/inngest/client", () => ({
  inngest: {
    send: (...args: unknown[]) => mockInngestSend(...args),
    createFunction: (...args: unknown[]) =>
      mockInngestCreateFunction(...args),
  },
}));

import { inngest } from "@/lib/inngest/client";
import {
  dispatchScheduledWorkflows,
  runDispatchScheduledWorkflows,
} from "@/lib/inngest/functions/dispatch-scheduled-workflows";

const NOW = new Date("2026-06-01T09:00:30.000Z");

describe("dispatch-scheduled-workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMaxStorageBytes.mockReturnValue(null);
    mockSelectFor.mockResolvedValue([]);
    mockInsertReturning.mockResolvedValue([{ id: "run-1" }]);
    vi.mocked(inngest.send).mockResolvedValue({ ids: ["evt-1"] } as never);
  });

  it("registers per-minute cron function with concurrency limit 1", async () => {
    const fn = dispatchScheduledWorkflows as unknown as {
      config: { id: string; triggers: Array<{ cron: string }>; concurrency: { limit: number } };
      handler: (ctx: { step: { run: (id: string, cb: () => Promise<unknown>) => Promise<unknown> } }) => Promise<unknown>;
    };
    expect(fn.config.id).toBe("dispatch-scheduled-workflows");
    expect(fn.config.triggers).toEqual([{ cron: "* * * * *" }]);
    expect(fn.config.concurrency).toEqual({ limit: 1 });

    const stepRun = vi.fn(async (_id: string, cb: () => Promise<unknown>) => cb());
    const result = await fn.handler({ step: { run: stepRun } });
    expect(stepRun).toHaveBeenCalledWith(
      "dispatch-due-workflow-schedules",
      expect.any(Function),
    );
    expect(result).toEqual({
      claimedCount: 0,
      dispatchedCount: 0,
      disabledCount: 0,
      failedCount: 0,
    });
  });

  it("claims due schedules, advances nextRunAt, inserts workflow_run, and sends idempotent event", async () => {
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-1",
        workflowId: "wf-1",
        nodeId: "node-1",
        userId: "user-1",
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        nextRunAt: new Date("2026-06-01T09:00:00.000Z"),
      },
    ]);

    const res = await runDispatchScheduledWorkflows(NOW);

    expect(res).toEqual({
      claimedCount: 1,
      dispatchedCount: 1,
      disabledCount: 0,
      failedCount: 0,
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        nextRunAt: new Date("2026-06-02T09:00:00.000Z"),
        lastRunAt: NOW,
      }),
    );
    expect(inngest.send).toHaveBeenCalledWith({
      id: `schedule:sched-1:${Math.floor(NOW.getTime() / 60_000)}`,
      name: "workflows/execute.run",
      data: {
        runId: "run-1",
        workflowId: "wf-1",
        userId: "user-1",
      },
    });
  });

  it("disables schedules with invalid stored cron expressions and falls back scheduledFor when nextRunAt is null", async () => {
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-bad",
        workflowId: "wf-bad",
        nodeId: "node-bad",
        userId: "user-1",
        cronExpression: "99 * * * *",
        timezone: "UTC",
        nextRunAt: new Date("2026-06-01T09:00:00.000Z"),
      },
      {
        id: "sched-ok",
        workflowId: "wf-ok",
        nodeId: "node-ok",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: null,
      },
    ]);

    const res = await runDispatchScheduledWorkflows(NOW);

    expect(res).toEqual({
      claimedCount: 1,
      dispatchedCount: 1,
      disabledCount: 1,
      failedCount: 0,
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, nextRunAt: null }),
    );
    expect(mockLog.warn).toHaveBeenCalled();
  });

  it("isolates per-schedule dispatch failures and marks inserted run as failed", async () => {
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-fail-send",
        workflowId: "wf-1",
        nodeId: "n-1",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
      {
        id: "sched-fail-insert",
        workflowId: "wf-2",
        nodeId: "n-2",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
      {
        id: "sched-good",
        workflowId: "wf-3",
        nodeId: "n-3",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
    ]);

    mockInsertReturning
      .mockResolvedValueOnce([{ id: "run-fail" }])
      .mockRejectedValueOnce("non-error failure")
      .mockResolvedValueOnce([{ id: "run-good" }]);

    vi.mocked(inngest.send)
      .mockRejectedValueOnce(new Error("Inngest unavailable"))
      .mockResolvedValueOnce({ ids: ["evt-good"] } as never);

    const res = await runDispatchScheduledWorkflows(NOW);

    expect(res).toEqual({
      claimedCount: 3,
      dispatchedCount: 1,
      disabledCount: 0,
      failedCount: 2,
    });
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: "Inngest unavailable",
      }),
    );
    expect(mockLog.error).toHaveBeenCalledTimes(2);
  });

  it("logs secondary DB update failure and still dispatches remaining claimed schedules", async () => {
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-fail-update",
        workflowId: "wf-1",
        nodeId: "n-1",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
      {
        id: "sched-next",
        workflowId: "wf-2",
        nodeId: "n-2",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
    ]);

    mockInsertReturning
      .mockResolvedValueOnce([{ id: "run-fail-update" }])
      .mockResolvedValueOnce([{ id: "run-next" }]);

    vi.mocked(inngest.send)
      .mockRejectedValueOnce(new Error("Inngest down"))
      .mockResolvedValueOnce({ ids: ["evt-next"] } as never);

    // 2 claim updates succeed, then failure-status update rejects
    mockUpdateWhere
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("DB write failed"));

    const res = await runDispatchScheduledWorkflows(NOW);

    expect(res).toEqual({
      claimedCount: 2,
      dispatchedCount: 1,
      disabledCount: 0,
      failedCount: 1,
    });
    expect(mockLog.error).toHaveBeenCalledWith(
      "Failed to mark scheduled workflow run as failed",
      expect.objectContaining({
        scheduleId: "sched-fail-update",
        runId: "run-fail-update",
        error: "DB write failed",
      }),
    );

    // Non-Error rejection in failure-status update
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-fail-update-str",
        workflowId: "wf-3",
        nodeId: "n-3",
        userId: "user-1",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
    ]);
    mockInsertReturning.mockResolvedValueOnce([{ id: "run-fail-str" }]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Send boom"));
    mockUpdateWhere
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce("string db failure");

    const res2 = await runDispatchScheduledWorkflows(NOW);
    expect(res2.failedCount).toBe(1);
    expect(mockLog.error).toHaveBeenCalledWith(
      "Failed to mark scheduled workflow run as failed",
      expect.objectContaining({
        scheduleId: "sched-fail-update-str",
        runId: "run-fail-str",
        error: "string db failure",
      }),
    );
  });

  it("filters out full users via fullStorageUserIdsSql before LIMIT when MAX_STORAGE_MB is set", async () => {
    const maxBytes = 10 * 1024 * 1024;
    mockGetMaxStorageBytes.mockReturnValueOnce(maxBytes);
    mockSelectFor.mockResolvedValueOnce([
      {
        id: "sched-ok",
        workflowId: "wf-ok",
        nodeId: "n-3",
        userId: "user-ok",
        cronExpression: "* * * * *",
        timezone: "UTC",
        nextRunAt: NOW,
      },
    ]);

    const res = await runDispatchScheduledWorkflows(NOW);
    expect(res).toEqual({
      claimedCount: 1,
      dispatchedCount: 1,
      disabledCount: 0,
      failedCount: 0,
    });
    expect(mockFullStorageUserIdsSql).toHaveBeenCalledWith(maxBytes);
    expect(inngest.send).toHaveBeenCalledTimes(1);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workflowId: "wf-ok",
          userId: "user-ok",
        }),
      }),
    );
  });

  it("dispatches more than 10 claimed schedules across bounded concurrency chunks", async () => {
    const rows = Array.from({ length: 12 }, (_, idx) => ({
      id: `sched-${idx}`,
      workflowId: `wf-${idx}`,
      nodeId: `node-${idx}`,
      userId: "user-1",
      cronExpression: "* * * * *",
      timezone: "UTC",
      nextRunAt: NOW,
    }));
    mockSelectFor.mockResolvedValueOnce(rows);
    for (let i = 0; i < 12; i++) {
      mockInsertReturning.mockResolvedValueOnce([{ id: `run-${i}` }]);
    }

    const res = await runDispatchScheduledWorkflows(NOW);
    expect(res).toEqual({
      claimedCount: 12,
      dispatchedCount: 12,
      disabledCount: 0,
      failedCount: 0,
    });
    expect(inngest.send).toHaveBeenCalledTimes(12);
  });
});
