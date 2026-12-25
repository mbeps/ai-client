import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportContext } from "@/types/lib/data-transfer/import-entities";

const { mockSyncWorkflowSchedules } = vi.hoisted(() => ({
  mockSyncWorkflowSchedules: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/workflows/sync-workflow-schedules", () => ({
  syncWorkflowSchedules: (...args: unknown[]) =>
    mockSyncWorkflowSchedules(...args),
}));

import { importWorkflows } from "@/lib/data-transfer/import-graphs";

function makeCtx(
  existingWorkflows: Array<Record<string, unknown>>,
  strategy: ImportContext["strategy"],
) {
  const insertedNodes: unknown[] = [];
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue(existingWorkflows),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((vals: unknown) => {
        if (Array.isArray(vals)) {
          insertedNodes.push(...vals);
          return Promise.resolve(undefined);
        }
        return {
          returning: vi.fn().mockResolvedValue([{ id: "new-wf-1" }]),
        };
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn().mockResolvedValue(undefined),
    })),
  };

  const ctx = {
    tx,
    userId: "user-1",
    strategy,
    owned: {
      kbIds: new Set<string>(),
      skillIds: new Set<string>(),
      promptIds: new Set<string>(),
      agentIds: new Set<string>(),
      projectIds: new Set<string>(),
      mcpServerIds: new Set<string>(),
    },
    maps: {
      modelKeyToId: new Map<string, string>(),
      skillIdMap: new Map<string, string>(),
      promptIdMap: new Map<string, string>(),
      agentIdMap: new Map<string, string>(),
      projectIdMap: new Map<string, string>(),
      chatIdMap: new Map<string, string>(),
      mcpServerIdMap: new Map<string, string>(),
    },
    warnings: [],
    strippedKbRefs: 0,
    orphanedAttachmentKeys: [],
    counts: {
      workflows: { created: 0, updated: 0, skipped: 0 },
      chats: { created: 0, updated: 0, skipped: 0 },
    },
  } as unknown as ImportContext;

  return { ctx, tx, insertedNodes };
}

describe("importWorkflows schedule sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls syncWorkflowSchedules after creating an imported workflow with nodes", async () => {
    const { ctx, tx } = makeCtx([], "rename");

    await importWorkflows(
      ctx,
      [
        {
          name: "Scheduled WF",
          description: null,
          nodes: [
            {
              id: "old-s1",
              type: "schedule_trigger",
              name: "Daily",
              position: { x: 0, y: 0 },
              data: {
                kind: "schedule_trigger",
                variableName: "sched",
                cronExpression: "0 9 * * *",
                timezone: "UTC",
                enabled: true,
              },
            },
          ],
          edges: [],
        } as never,
      ],
      new Set(["workflows"]),
    );

    expect(mockSyncWorkflowSchedules).toHaveBeenCalledTimes(1);
    expect(mockSyncWorkflowSchedules).toHaveBeenCalledWith(
      tx,
      "new-wf-1",
      [
        expect.objectContaining({
          workflowId: "new-wf-1",
          type: "schedule_trigger",
        }),
      ],
    );
  });

  it("calls syncWorkflowSchedules with empty nodes when overwriting a workflow with no nodes", async () => {
    const { ctx, tx } = makeCtx(
      [
        {
          id: "existing-wf-1",
          name: "Scheduled WF",
          webhookSecret: "sec",
          skillIds: [],
          subagentIds: [],
        },
      ],
      "overwrite",
    );

    await importWorkflows(
      ctx,
      [
        {
          name: "Scheduled WF",
          description: null,
          nodes: [],
          edges: [],
        } as never,
      ],
      new Set(["workflows"]),
    );

    expect(mockSyncWorkflowSchedules).toHaveBeenCalledTimes(1);
    expect(mockSyncWorkflowSchedules).toHaveBeenCalledWith(
      tx,
      "existing-wf-1",
      [],
    );
  });

  it("does not call syncWorkflowSchedules when creating a workflow with no nodes", async () => {
    const { ctx } = makeCtx([], "rename");

    await importWorkflows(
      ctx,
      [
        {
          name: "Empty WF",
          description: null,
          nodes: [],
          edges: [],
        } as never,
      ],
      new Set(["workflows"]),
    );

    expect(mockSyncWorkflowSchedules).not.toHaveBeenCalled();
  });
});
