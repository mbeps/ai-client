import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncWorkflowSchedules } from "@/lib/workflows/sync-workflow-schedules";
import type { WorkflowNode } from "@/types/workflows/workflow";

const NOW = new Date("2026-06-01T08:00:00.000Z");

function createScheduleNode(
  id: string,
  overrides: Partial<{
    cronExpression: string;
    timezone: string;
    enabled: boolean;
  }> = {},
): WorkflowNode {
  return {
    id,
    type: "schedule_trigger",
    name: "Schedule",
    position: { x: 0, y: 0 },
    data: {
      kind: "schedule_trigger",
      variableName: `sched_${id}`,
      cronExpression: overrides.cronExpression ?? "0 9 * * *",
      timezone: overrides.timezone ?? "UTC",
      enabled: overrides.enabled ?? true,
    },
  };
}

function createManualNode(id: string): WorkflowNode {
  return {
    id,
    type: "manual_trigger",
    name: "Manual",
    position: { x: 0, y: 0 },
    data: { kind: "manual_trigger", variableName: "manual" },
  };
}

function createMockTx(existingRows: Array<Record<string, unknown>>) {
  const selectWhere = vi.fn().mockResolvedValue(existingRows);
  const insertValues = vi.fn().mockResolvedValue(undefined);
  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const updateSet = vi.fn(() => ({ where: updateWhere }));
  const deleteWhere = vi.fn().mockResolvedValue(undefined);

  const tx = {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: selectWhere })) })),
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({ set: updateSet })),
    delete: vi.fn(() => ({ where: deleteWhere })),
  };

  return { tx, selectWhere, insertValues, updateSet, updateWhere, deleteWhere };
}

describe("syncWorkflowSchedules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exits early when workflow has no schedule nodes and no existing schedule rows", async () => {
    const { tx } = createMockTx([]);
    await syncWorkflowSchedules(tx as never, "wf-1", [createManualNode("m1")], NOW);

    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("inserts new enabled and disabled schedule nodes", async () => {
    const { tx, insertValues } = createMockTx([]);
    await syncWorkflowSchedules(
      tx as never,
      "wf-1",
      [
        createScheduleNode("s1", { enabled: true, cronExpression: "0 9 * * *" }),
        createScheduleNode("s2", { enabled: false, cronExpression: "0 12 * * *" }),
      ],
      NOW,
    );

    expect(tx.insert).toHaveBeenCalledTimes(1);
    const inserted = insertValues.mock.calls[0]?.[0] as Array<
      Record<string, unknown>
    >;
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toMatchObject({
      workflowId: "wf-1",
      nodeId: "s1",
      cronExpression: "0 9 * * *",
      timezone: "UTC",
      enabled: true,
      lastRunAt: null,
    });
    expect((inserted[0].nextRunAt as Date).toISOString()).toBe(
      "2026-06-01T09:00:00.000Z",
    );
    expect(inserted[1]).toMatchObject({
      workflowId: "wf-1",
      nodeId: "s2",
      enabled: false,
      nextRunAt: null,
      lastRunAt: null,
    });
  });

  it("skips update when cron, timezone, enabled, and nextRunAt are unchanged", async () => {
    const { tx } = createMockTx([
      {
        id: "row-1",
        workflowId: "wf-1",
        nodeId: "s1",
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
        nextRunAt: new Date("2026-06-01T09:00:00.000Z"),
        lastRunAt: new Date("2026-05-31T09:00:00.000Z"),
      },
    ]);

    await syncWorkflowSchedules(tx as never, "wf-1", [createScheduleNode("s1")], NOW);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("recomputes nextRunAt when cron, timezone, or missing nextRunAt changes", async () => {
    const { tx, updateSet } = createMockTx([
      {
        id: "row-1",
        workflowId: "wf-1",
        nodeId: "s1",
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
        nextRunAt: new Date("2026-06-01T09:00:00.000Z"),
        lastRunAt: new Date("2026-05-31T09:00:00.000Z"),
      },
      {
        id: "row-2",
        workflowId: "wf-1",
        nodeId: "s2",
        cronExpression: "0 10 * * *",
        timezone: "UTC",
        enabled: true,
        nextRunAt: null,
        lastRunAt: null,
      },
    ]);

    await syncWorkflowSchedules(
      tx as never,
      "wf-1",
      [
        createScheduleNode("s1", { cronExpression: "30 10 * * *" }),
        createScheduleNode("s2", { cronExpression: "0 10 * * *" }),
      ],
      NOW,
    );

    expect(tx.update).toHaveBeenCalledTimes(2);
    expect(updateSet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        cronExpression: "30 10 * * *",
        nextRunAt: new Date("2026-06-01T10:30:00.000Z"),
      }),
    );
    expect(updateSet).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        cronExpression: "0 10 * * *",
        nextRunAt: new Date("2026-06-01T10:00:00.000Z"),
      }),
    );
  });

  it("clears nextRunAt when disabled and deletes removed schedule nodes", async () => {
    const { tx, updateSet, deleteWhere } = createMockTx([
      {
        id: "row-1",
        workflowId: "wf-1",
        nodeId: "s1",
        cronExpression: "0 9 * * *",
        timezone: "UTC",
        enabled: true,
        nextRunAt: new Date("2026-06-01T09:00:00.000Z"),
        lastRunAt: null,
      },
      {
        id: "row-removed",
        workflowId: "wf-1",
        nodeId: "s-old",
        cronExpression: "0 12 * * *",
        timezone: "UTC",
        enabled: true,
        nextRunAt: new Date("2026-06-01T12:00:00.000Z"),
        lastRunAt: null,
      },
    ]);

    await syncWorkflowSchedules(
      tx as never,
      "wf-1",
      [createScheduleNode("s1", { enabled: false })],
      NOW,
    );

    expect(deleteWhere).toHaveBeenCalledTimes(1);
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: false,
        nextRunAt: null,
      }),
    );
  });

  it("defaults now parameter when omitted", async () => {
    const { tx, insertValues } = createMockTx([]);
    await syncWorkflowSchedules(tx as never, "wf-1", [
      createScheduleNode("s1", { cronExpression: "* * * * *", enabled: true }),
    ]);
    const inserted = insertValues.mock.calls[0]?.[0] as Array<
      Record<string, unknown>
    >;
    expect(inserted[0].nextRunAt).toBeInstanceOf(Date);
  });
});
