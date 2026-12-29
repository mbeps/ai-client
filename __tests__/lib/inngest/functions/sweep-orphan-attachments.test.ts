import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockDeleteWhere = vi.hoisted(() => vi.fn());
const mockSweepOrphanedAttachmentKeys = vi.hoisted(() => vi.fn());
const mockCreateFunction = vi.hoisted(
  () => (_config: unknown, handler: (ctx: unknown) => Promise<unknown>) =>
    handler,
);

vi.mock("@/drizzle/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: mockSelectLimit })),
      })),
    })),
    delete: vi.fn(() => ({ where: vi.fn(() => ({ returning: mockDeleteWhere })) })),
  },
}));

vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));

vi.mock("@/lib/inngest/client", () => ({
  inngest: {
    createFunction: mockCreateFunction,
    send: vi.fn(),
    realtime: { publish: vi.fn() },
  },
}));

import { sweepOrphanAttachments } from "@/lib/inngest/functions/sweep-orphan-attachments";

const run = sweepOrphanAttachments as unknown as (context: {
  step: { run: (id: string, fn: () => Promise<unknown>) => Promise<unknown> };
}) => Promise<unknown>;

const step = { run: vi.fn((_id: string, fn: () => Promise<unknown>) => fn()) };

describe("sweepOrphanAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectLimit.mockResolvedValue([]);
    mockDeleteWhere.mockResolvedValue([]);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue({ deleted: [], retained: [], failed: [] });
  });

  it("no-ops when no stale unlinked attachment rows exist", async () => {
    const result = await run({ step });
    expect(result).toEqual({ deletedCount: 0, sweptKeyCount: 0 });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("deletes stale unlinked rows and sweeps unique S3 keys", async () => {
    const candidates = [
      { id: "att-1", key: "agent-outputs/u1/shared.xlsx" },
      { id: "att-2", key: "agent-outputs/u1/shared.xlsx" },
      { id: "att-3", key: "agent-outputs/u1/other.png" },
    ];
    mockSelectLimit.mockResolvedValueOnce(candidates);
    mockDeleteWhere.mockResolvedValueOnce(candidates.slice(0, 2));
    mockSweepOrphanedAttachmentKeys.mockResolvedValueOnce({
      deleted: [candidates[0].key], retained: [candidates[2].key], failed: [],
    });

    const result = await run({ step });
    expect(result).toEqual({ deletedCount: 2, sweptKeyCount: 1 });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "agent-outputs/u1/shared.xlsx",
      "agent-outputs/u1/shared.xlsx",
      "agent-outputs/u1/other.png",
    ]);
  });

  it("checkpoints candidates before deleting rows and retries S3 failure", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ id: "att-1", key: "orphan" }]);
    mockSweepOrphanedAttachmentKeys.mockResolvedValueOnce({ deleted: [], retained: [], failed: ["orphan"] });
    await expect(run({ step })).rejects.toThrow("could not be deleted");
    expect(step.run.mock.calls.map(([id]) => id)).toEqual([
      "capture-stale-attachment-candidates",
      "delete-stale-attachment-rows",
      "sweep-unreferenced-attachment-objects",
    ]);
  });
});
