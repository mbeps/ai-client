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
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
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

import {
  runSweepOrphanAttachments,
  sweepOrphanAttachments,
} from "@/lib/inngest/functions/sweep-orphan-attachments";

describe("sweepOrphanAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectLimit.mockResolvedValue([]);
    mockDeleteWhere.mockResolvedValue(undefined);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
  });

  it("no-ops when no stale unlinked attachment rows exist", async () => {
    const result = await runSweepOrphanAttachments();
    expect(result).toEqual({ deletedCount: 0, sweptKeyCount: 0 });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("deletes stale unlinked rows and sweeps unique S3 keys", async () => {
    mockSelectLimit.mockResolvedValueOnce([
      { id: "att-1", key: "agent-outputs/u1/shared.xlsx" },
      { id: "att-2", key: "agent-outputs/u1/shared.xlsx" },
      { id: "att-3", key: "agent-outputs/u1/other.png" },
    ]);

    const result = await runSweepOrphanAttachments();
    expect(result).toEqual({ deletedCount: 3, sweptKeyCount: 2 });
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "agent-outputs/u1/shared.xlsx",
      "agent-outputs/u1/other.png",
    ]);
  });

  it("executes inside an Inngest step", async () => {
    const step = {
      run: vi.fn((_id: string, fn: () => Promise<unknown>) => fn()),
    };
    const handler = sweepOrphanAttachments as unknown as (ctx: {
      step: typeof step;
    }) => Promise<unknown>;

    const res = await handler({ step });
    expect(step.run).toHaveBeenCalledWith(
      "sweep-stale-attachments",
      expect.any(Function),
    );
    expect(res).toEqual({ deletedCount: 0, sweptKeyCount: 0 });
  });
});
