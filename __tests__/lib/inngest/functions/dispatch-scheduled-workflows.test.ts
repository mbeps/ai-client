import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockLog,
  mockInngestSend,
  mockInngestCreateFunction,
  mockSelectFor,
  mockInsertValues,
  mockSelectDeliveries,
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
  const mockSelectDeliveries = vi.fn();
  const mockSelectFrom = vi.fn(() => ({
    innerJoin: mockSelectInnerJoin,
    where: () => ({ orderBy: () => ({ limit: mockSelectDeliveries }) }),
  }));

  const mockInsertValues = vi.fn();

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
    mockInsertValues,
  mockSelectDeliveries,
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

function delivery(scheduleId: string, runId: string, workflowId = "wf-1", userId = "user-1", scheduledFor = NOW) {
  return { dispatchId: `schedule:${scheduleId}:${scheduledFor.toISOString()}`, runId, workflowId, userId };
}

describe("dispatch-scheduled-workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMaxStorageBytes.mockReturnValue(null);
    mockSelectFor.mockResolvedValue([]);
    mockInsertValues.mockResolvedValue(undefined);
    mockSelectDeliveries.mockResolvedValue([]);
    mockUpdateWhere.mockReset().mockResolvedValue(undefined);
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

    mockSelectDeliveries.mockResolvedValueOnce([delivery("sched-1", "run-1", "wf-1", "user-1", new Date("2026-06-01T09:00:00.000Z"))]);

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
      id: "schedule:sched-1:2026-06-01T09:00:00.000Z",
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

    mockSelectDeliveries.mockResolvedValueOnce([delivery("sched-ok", "run-1", "wf-ok")]);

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

  it("reuses a persisted run and occurrence ID after an ambiguous send", async () => {
    const uncertain = delivery("sched-1", "run-1");
    const other = delivery("sched-2", "run-2", "wf-2");
    mockSelectDeliveries.mockResolvedValueOnce([uncertain, other]).mockResolvedValueOnce([uncertain]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Response lost"));

    await expect(runDispatchScheduledWorkflows(NOW)).resolves.toMatchObject({
      claimedCount: 0, dispatchedCount: 1, failedCount: 1,
    });
    await expect(runDispatchScheduledWorkflows(new Date(NOW.getTime() + 60_000))).resolves.toMatchObject({
      claimedCount: 0, dispatchedCount: 1, failedCount: 0,
    });
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalledWith({ updatedAt: NOW });
    expect(mockUpdateSet.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(inngest.send).mock.invocationCallOrder[0]);
    expect(inngest.send).toHaveBeenNthCalledWith(1, expect.objectContaining({
      id: uncertain.dispatchId, data: expect.objectContaining({ runId: uncertain.runId }),
    }));
    expect(inngest.send).toHaveBeenNthCalledWith(3, expect.objectContaining({
      id: uncertain.dispatchId, data: expect.objectContaining({ runId: uncertain.runId }),
    }));
  });

  it("leaves an accepted event recoverable when the acknowledgement write fails", async () => {
    mockSelectDeliveries.mockResolvedValueOnce([delivery("sched-1", "run-1")]);
    mockUpdateWhere.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("DB unavailable"));
    await expect(runDispatchScheduledWorkflows(NOW)).resolves.toMatchObject({ failedCount: 1 });
    expect(mockLog.warn).toHaveBeenCalledWith(expect.stringContaining("delivery unconfirmed"), { runId: "run-1" });
    expect(mockUpdateSet).not.toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("does not advance a schedule or deliver events when the occurrence insert fails", async () => {
    mockSelectFor.mockResolvedValueOnce([{
      id: "sched-1", workflowId: "wf-1", userId: "user-1", nodeId: "node-1",
      cronExpression: "* * * * *", timezone: "UTC", nextRunAt: NOW,
    }]);
    mockInsertValues.mockRejectedValueOnce(new Error("Insert failed"));
    await expect(runDispatchScheduledWorkflows(NOW)).rejects.toThrow("Insert failed");
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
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

    mockSelectDeliveries.mockResolvedValueOnce([delivery("sched-ok", "run-1", "wf-ok", "user-ok")]);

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
    mockSelectDeliveries.mockResolvedValueOnce(rows.map((row, index) =>
      delivery(row.id, `run-${index}`, row.workflowId),
    ));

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
