import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDeleteWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockUpdateSet = vi.hoisted(() => vi.fn(() => ({ where: mockUpdateWhere })));
const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockSweepOrphanedAttachmentKeys = vi.hoisted(() => vi.fn());

vi.mock("@/drizzle/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: mockSelectLimit })),
      })),
    })),
    update: vi.fn(() => ({ set: mockUpdateSet })),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
  },
}));

vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));

import {
  cleanupStagedAttachments,
  reconcileStagedAttachments,
} from "@/lib/chat/cleanup-staged-attachments";

describe("cleanupStagedAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
    mockSelectLimit.mockResolvedValue([]);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
  });

  it("no-ops when no staged ids or keys are present", async () => {
    await cleanupStagedAttachments("user-1", [], []);
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("deletes unlinked attachment rows and sweeps orphaned S3 keys", async () => {
    await cleanupStagedAttachments(
      "user-1",
      ["att-1", "att-2"],
      ["agent-outputs/user-1/att-1-a.xlsx"],
    );
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "agent-outputs/user-1/att-1-a.xlsx",
    ]);
  });

  it("skips DB delete when only keys are present and skips sweep when only ids are present", async () => {
    await cleanupStagedAttachments("user-1", ["att-1"], []);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();

    vi.clearAllMocks();
    await cleanupStagedAttachments("user-1", [], ["k-1"]);
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith(["k-1"]);
  });
});

describe("reconcileStagedAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
    mockSelectLimit.mockResolvedValue([]);
    mockSweepOrphanedAttachmentKeys.mockResolvedValue(undefined);
  });

  it("no-ops when userId is missing or nothing is staged", async () => {
    await reconcileStagedAttachments({
      chatId: "c1",
      stagedAttachmentIds: ["att-1"],
      stagedAttachmentKeys: ["k-1"],
    });
    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      stagedAttachmentIds: [],
      stagedAttachmentKeys: [],
    });
    expect(mockSelectLimit).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockDeleteWhere).not.toHaveBeenCalled();
  });

  it("links staged attachments instead of deleting when assistantMessageId exists", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ id: "msg-existing" }]);

    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      assistantMessageId: "msg-existing",
      stagedAttachmentIds: ["att-1"],
      stagedAttachmentKeys: ["k-1"],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith({ messageId: "msg-existing" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("links staged attachments to partial message found by userMessageId", async () => {
    mockSelectLimit
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "msg-partial" }]);

    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      userMessageId: "msg-user",
      assistantMessageId: "msg-server",
      stagedAttachmentIds: ["att-1"],
      stagedAttachmentKeys: ["k-1"],
    });

    expect(mockUpdateSet).toHaveBeenCalledWith({ messageId: "msg-partial" });
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("skips update when existing message found but stagedAttachmentIds is empty", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ id: "msg-existing" }]);

    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      assistantMessageId: "msg-existing",
      stagedAttachmentIds: [],
      stagedAttachmentKeys: ["k-1"],
    });

    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockDeleteWhere).not.toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("deletes and sweeps when no assistant message exists", async () => {
    mockSelectLimit.mockResolvedValueOnce("not-an-array");
    mockSelectLimit.mockResolvedValueOnce("not-an-array");

    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      userMessageId: "msg-user",
      assistantMessageId: "msg-missing",
      stagedAttachmentIds: ["att-1"],
      stagedAttachmentKeys: ["k-1"],
    });

    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith(["k-1"]);
  });

  it("deletes and sweeps when neither assistantMessageId nor userMessageId is provided", async () => {
    await reconcileStagedAttachments({
      userId: "u1",
      chatId: "c1",
      stagedAttachmentIds: ["att-1"],
      stagedAttachmentKeys: ["k-1"],
    });

    expect(mockSelectLimit).not.toHaveBeenCalled();
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith(["k-1"]);
  });
});
