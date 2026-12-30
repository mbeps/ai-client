import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { inngest } from "@/lib/inngest/client";

const mockRequireSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

const mockRequireAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

const mockCheckRateLimit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mockCheckRateLimit,
}));

const mockResolveMimeType = vi.hoisted(() => vi.fn());
vi.mock("@/lib/attachments/resolve-mime-type", () => ({
  resolveMimeType: mockResolveMimeType,
}));

const mockUploadObject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/upload-object", () => ({
  uploadObject: mockUploadObject,
}));

const mockSweepOrphanedAttachmentKeys = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
);
vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));

const mockLockAndCheckUserStorage = vi.hoisted(() =>
  vi.fn().mockResolvedValue(true),
);
const mockIsCurrentUserStorageFull = vi.hoisted(() =>
  vi.fn().mockResolvedValue(false),
);
vi.mock("@/lib/storage/current-user-storage", () => ({
  isCurrentUserStorageFull: mockIsCurrentUserStorageFull,
}));
vi.mock("@/lib/storage/storage-quota", () => ({
  lockAndCheckUserStorage: mockLockAndCheckUserStorage,
  STORAGE_LIMIT_MESSAGE:
    "Storage limit reached. Free up space in Settings > Storage.",
}));

const mockGetSubscriptionToken = vi.hoisted(() => vi.fn());
vi.mock("inngest/react", () => ({
  getClientSubscriptionToken: mockGetSubscriptionToken,
}));

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockSelectLimit = vi.hoisted(() => vi.fn());
const mockSelectOrderBy = vi.hoisted(() => vi.fn());
const mockInsertReturning = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() =>
  vi.fn(() => ({ returning: mockInsertReturning })),
);
const mockUpdateReturning = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() =>
  vi.fn(() => ({ returning: mockUpdateReturning })),
);
const mockUpdateSet = vi.hoisted(() =>
  vi.fn(() => ({ where: mockUpdateWhere })),
);
const mockDeleteReturning = vi.hoisted(() => vi.fn());
const mockDeleteWhere = vi.hoisted(() =>
  vi.fn(() => ({ returning: mockDeleteReturning })),
);

const mockDb = vi.hoisted(() => ({
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: (...args: unknown[]) => {
        const direct = mockSelectWhere(...args);
        return Object.assign(Promise.resolve(direct), {
          limit: mockSelectLimit,
          orderBy: mockSelectOrderBy,
        });
      },
    })),
  })),
  insert: vi.fn(() => ({ values: mockInsertValues })),
  update: vi.fn(() => ({ set: mockUpdateSet })),
  delete: vi.fn(() => ({ where: mockDeleteWhere })),
  transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockDb)),
}));

vi.mock("@/drizzle/db", () => ({
  db: mockDb,
}));

import { approveWorkflowRunAction } from "@/actions/workflow-runs/approve-workflow-run";
import { cleanupUnclaimedWorkflowInputs } from "@/actions/workflow-runs/cleanup-unclaimed-workflow-inputs";
import { createWorkflowRun } from "@/actions/workflow-runs/create-workflow-run";
import { getWorkflowRun } from "@/actions/workflow-runs/get-workflow-run";
import { getWorkflowRunRealtimeToken } from "@/actions/workflow-runs/get-workflow-run-realtime-token";
import { listWorkflowRuns } from "@/actions/workflow-runs/list-workflow-runs";
import { startWorkflowRunAction } from "@/actions/workflow-runs/start-workflow-run";
import { uploadWorkflowRunInput } from "@/actions/workflow-runs/upload-workflow-run-input";

const WF_ID = "11111111-1111-4111-8111-111111111111";
const RUN_ID = "22222222-2222-4222-8222-222222222222";

describe("Workflow Run Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockCheckRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
    mockResolveMimeType.mockResolvedValue(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    mockUploadObject.mockResolvedValue(undefined);
    mockGetSubscriptionToken.mockResolvedValue({ token: "rt-token" });
    mockSelectLimit.mockResolvedValue([{ id: WF_ID, userId: "user-1" }]);
    mockSelectWhere.mockResolvedValue([{ id: RUN_ID, workflowId: WF_ID, userId: "user-1" }]);
    mockSelectOrderBy.mockImplementation(() => ({
      limit: mockSelectLimit,
    }));
    mockInsertReturning.mockResolvedValue([
      { id: RUN_ID, workflowId: WF_ID, userId: "user-1", status: "pending" },
    ]);
    mockUpdateReturning.mockResolvedValue([
      { id: RUN_ID, workflowId: WF_ID, userId: "user-1", status: "running" },
    ]);
    mockDeleteReturning.mockResolvedValue([]);
  });

  it("converts unexpected transaction errors at the action boundary", async () => {
    mockSelectWhere.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mockDb.transaction.mockRejectedValueOnce(new Error("database unavailable"));
    expect(await createWorkflowRun({ workflowId: WF_ID })).toMatchObject({ ok: false, error: { code: ERROR_CODE.INTERNAL } });
  });

  it("allows a tool gate with no pending approvals", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: RUN_ID, workflowId: WF_ID, userId: "user-1", status: "awaiting_tool_approval", currentNodeId: "node", nodeStates: { node: { gateId: "gate", status: "awaiting_tool_approval" } } }]);
    expect(await approveWorkflowRunAction({ runId: RUN_ID, nodeId: "node", approved: true })).toMatchObject({ ok: true });
  });

  it("createWorkflowRun validates input, verifies workflow ownership, and inserts run", async () => {
    mockSelectWhere.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const res = await createWorkflowRun({ workflowId: WF_ID, dryRun: true });
    expect(res.ok).toBe(true);

    const bad = await createWorkflowRun({ workflowId: "not-uuid" });
    expect(bad.ok).toBe(false);

    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    const missing = await createWorkflowRun({ workflowId: WF_ID });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe(ERROR_CODE.NOT_FOUND);

    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Forbidden" },
    });
    const forbidden = await createWorkflowRun({ workflowId: WF_ID });
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.error.code).toBe(ERROR_CODE.FORBIDDEN);
  });

  it("startWorkflowRunAction retries with the same dispatch ID and does not roll back worker state", async () => {
    const run = { workflowId: WF_ID, status: "pending", triggerType: "manual" };
    mockSelectWhere.mockResolvedValueOnce([run]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Acknowledgement lost"));

    await expect(startWorkflowRunAction(RUN_ID)).resolves.toMatchObject({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, ref: expect.any(String) },
    });
    expect(mockUpdateSet).not.toHaveBeenCalled();

    mockSelectWhere.mockResolvedValueOnce([run]);
    await expect(startWorkflowRunAction(RUN_ID)).resolves.toEqual({ ok: true, value: { success: true } });
    expect(inngest.send).toHaveBeenCalledTimes(2);
    expect(vi.mocked(inngest.send).mock.calls[0]).toEqual(vi.mocked(inngest.send).mock.calls[1]);
    expect(inngest.send).toHaveBeenCalledWith({
      id: `workflow-run:${RUN_ID}`,
      name: "workflows/execute.run",
      data: { runId: RUN_ID, workflowId: WF_ID, userId: "user-1" },
    });

    mockSelectWhere.mockResolvedValueOnce([{ ...run, triggerType: "webhook" }]);
    expect((await startWorkflowRunAction(RUN_ID)).ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledTimes(2);

    mockSelectWhere.mockResolvedValueOnce([{ ...run, status: "running" }]);
    expect((await startWorkflowRunAction(RUN_ID)).ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledTimes(2);

    mockSelectWhere.mockResolvedValueOnce([]);
    expect((await startWorkflowRunAction(RUN_ID)).ok).toBe(false);

    mockSelectWhere.mockResolvedValueOnce([run]);
    mockUpdateWhere.mockRejectedValueOnce(new Error("Acknowledged but DB unavailable"));
    expect((await startWorkflowRunAction(RUN_ID)).ok).toBe(true);
  });

  it("approveWorkflowRunAction validates payload, checks ownership, gate state, and dispatches workflows/run.approved", async () => {
    const waitingToolRun = {
      id: RUN_ID,
      workflowId: WF_ID,
      userId: "user-1",
      status: "awaiting_tool_approval",
      currentNodeId: "node-1",
      nodeStates: {
        "node-1": {
          status: "awaiting_tool_approval",
          gateId: "gate-1",
          pendingToolApprovals: [
            {
              approvalId: "app-1",
              toolCallId: "tc-1",
              toolName: "delete_item",
              args: {},
              signature: "sig-1",
            },
          ],
        },
      },
    };
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);

    const res = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
      toolDecisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(res.ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledWith({
      id: `wf-approval:${RUN_ID}:node-1:gate-1`,
      name: "workflows/run.approved",
      data: {
        runId: RUN_ID,
        nodeId: "node-1",
        gateId: "gate-1",
        approved: true,
        feedback: undefined,
        toolDecisions: [{ approvalId: "app-1", approved: true }],
      },
    });

    // Rejects stale gateId
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const staleGate = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "stale-gate",
      approved: true,
      toolDecisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(staleGate.ok).toBe(false);
    if (!staleGate.ok) expect(staleGate.error.code).toBe(ERROR_CODE.CONFLICT);

    // Rejects wrong status or wrong currentNodeId
    mockSelectWhere.mockResolvedValueOnce([{ ...waitingToolRun, status: "running" }]);
    const wrongStatus = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
    });
    expect(wrongStatus.ok).toBe(false);
    if (!wrongStatus.ok) expect(wrongStatus.error.code).toBe(ERROR_CODE.CONFLICT);

    // Rejects mismatched toolDecisions when awaiting_tool_approval and approved !== false
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const badDecisions = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
      toolDecisions: [{ approvalId: "wrong-id", approved: true }],
    });
    expect(badDecisions.ok).toBe(false);
    if (!badDecisions.ok) expect(badDecisions.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Rejects approved: true with undefined toolDecisions when tools are pending
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const missingDecisions = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
    });
    expect(missingDecisions.ok).toBe(false);
    if (!missingDecisions.ok) expect(missingDecisions.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Accepts explicit stopRun: true on awaiting_tool_approval with matching gateId, approved: false, and no positive decisions
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const stopRes = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-1",
      approved: false,
      stopRun: true,
      toolDecisions: [{ approvalId: "app-1", approved: false }],
    });
    expect(stopRes.ok).toBe(true);
    expect(inngest.send).toHaveBeenLastCalledWith({
      id: `wf-approval:${RUN_ID}:node-1:gate-1`,
      name: "workflows/run.approved",
      data: {
        runId: RUN_ID,
        nodeId: "node-1",
        gateId: "gate-1",
        approved: false,
        stopRun: true,
        feedback: undefined,
        toolDecisions: [{ approvalId: "app-1", approved: false }],
      },
    });

    // Rejects stopRun: true without explicit gateId
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const stopNoGate = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: false,
      stopRun: true,
    });
    expect(stopNoGate.ok).toBe(false);
    if (!stopNoGate.ok) expect(stopNoGate.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Rejects stopRun: true with approved: true
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const stopApproved = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-1",
      approved: true,
      stopRun: true,
    });
    expect(stopApproved.ok).toBe(false);
    if (!stopApproved.ok) expect(stopApproved.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Rejects stopRun: true with any positive tool decision
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const stopPositiveDecision = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-1",
      approved: false,
      stopRun: true,
      toolDecisions: [{ approvalId: "app-1", approved: true }],
    });
    expect(stopPositiveDecision.ok).toBe(false);
    if (!stopPositiveDecision.ok) {
      expect(stopPositiveDecision.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }

    // Rejects stopRun: true on awaiting_review status
    mockSelectWhere.mockResolvedValueOnce([
      { ...waitingToolRun, status: "awaiting_review" },
    ]);
    const stopOnReview = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-1",
      approved: false,
      stopRun: true,
    });
    expect(stopOnReview.ok).toBe(false);
    if (!stopOnReview.ok) expect(stopOnReview.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Rejects duplicate approvalIds in toolDecisions
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const dupDecisions = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-1",
      approved: false,
      stopRun: true,
      toolDecisions: [
        { approvalId: "app-1", approved: false },
        { approvalId: "app-1", approved: false },
      ],
    });
    expect(dupDecisions.ok).toBe(false);
    if (!dupDecisions.ok) expect(dupDecisions.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Bulk rejection (approved: false, toolDecisions omitted) is allowed
    mockSelectWhere.mockResolvedValueOnce([waitingToolRun]);
    const bulkReject = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: false,
    });
    expect(bulkReject.ok).toBe(true);

    // Rejects with CONFLICT when activeGateId is missing (nodeStates is null or gateId omitted)
    mockSelectWhere.mockResolvedValueOnce([
      {
        ...waitingToolRun,
        nodeStates: null,
      },
    ]);
    const nullStatesRes = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
    });
    expect(nullStatesRes.ok).toBe(false);
    if (!nullStatesRes.ok) {
      expect(nullStatesRes.error.code).toBe(ERROR_CODE.CONFLICT);
    }

    mockSelectWhere.mockResolvedValueOnce([
      {
        ...waitingToolRun,
        nodeStates: { "node-1": { status: "awaiting_tool_approval" } },
      },
    ]);
    const noGateRes = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: true,
    });
    expect(noGateRes.ok).toBe(false);
    if (!noGateRes.ok) {
      expect(noGateRes.error.code).toBe(ERROR_CODE.CONFLICT);
    }

    // Works for awaiting_review without toolDecisions and passes idempotent event id
    vi.mocked(inngest.send).mockClear();
    mockSelectWhere.mockResolvedValueOnce([
      {
        id: RUN_ID,
        workflowId: WF_ID,
        userId: "user-1",
        status: "awaiting_review",
        currentNodeId: "node-1",
        nodeStates: {
          "node-1": { status: "awaiting_review", gateId: "gate-rev" },
        },
      },
    ]);
    const reviewRes = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-rev",
      approved: true,
    });
    expect(reviewRes.ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        id: `wf-approval:${RUN_ID}:node-1:gate-rev`,
        name: "workflows/run.approved",
      }),
    );

    mockSelectWhere.mockResolvedValueOnce([
      {
        id: RUN_ID,
        status: "awaiting_review",
        currentNodeId: "node-1",
        nodeStates: {
          "node-1": { status: "awaiting_review", gateId: "gate-input" },
        },
      },
    ]);
    const pollutedInput = JSON.parse(
      '{"note":"approved","__proto__":{"polluted":true},"nested":{"constructor":"bad","prototype":"bad","safe":42},"items":[{"prototype":"strip","label":"ok"}]}',
    );
    const inputRes = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      gateId: "gate-input",
      approved: true,
      userInput: pollutedInput,
    });
    expect(inputRes.ok).toBe(true);
    const sentCalls = vi.mocked(inngest.send).mock.calls;
    const lastSent = sentCalls[sentCalls.length - 1]?.[0] as {
      data?: { userInput?: Record<string, unknown> };
    };
    expect(lastSent.data?.userInput).toEqual({
      note: "approved",
      nested: { safe: 42 },
      items: [{ label: "ok" }],
    });
    expect(Object.hasOwn(lastSent.data?.userInput ?? {}, "__proto__")).toBe(
      false,
    );
    expect(
      Object.hasOwn(
        (lastSent.data?.userInput?.nested as Record<string, unknown>) ?? {},
        "constructor",
      ),
    ).toBe(false);

    mockSelectWhere.mockResolvedValueOnce([]);
    const miss = await approveWorkflowRunAction({
      runId: RUN_ID,
      nodeId: "node-1",
      approved: false,
    });
    expect(miss.ok).toBe(false);

    const invalidApproval = await approveWorkflowRunAction({
      runId: "not-uuid",
      nodeId: "node-1",
      approved: true,
    });
    expect(invalidApproval.ok).toBe(false);
    if (!invalidApproval.ok) {
      expect(invalidApproval.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
  });

  it("getWorkflowRun, listWorkflowRuns, and getWorkflowRunRealtimeToken handle auth and results", async () => {
    const got = await getWorkflowRun(RUN_ID);
    expect(got.ok).toBe(true);

    mockSelectWhere.mockResolvedValueOnce([]);
    const miss = await getWorkflowRun(RUN_ID);
    expect(miss.ok).toBe(false);

    mockSelectLimit.mockResolvedValueOnce([{ id: RUN_ID }]);
    const listed = await listWorkflowRuns(WF_ID);
    expect(listed.ok).toBe(true);

    const tokenRes = await getWorkflowRunRealtimeToken(RUN_ID);
    expect(tokenRes.ok).toBe(true);

    mockSelectWhere.mockResolvedValueOnce([]);
    const unauthToken = await getWorkflowRunRealtimeToken(RUN_ID);
    expect(unauthToken.ok).toBe(false);
    if (!unauthToken.ok) expect(unauthToken.error.code).toBe(ERROR_CODE.UNAUTHORIZED);
  });

  it("uploadWorkflowRunInput enforces rate limits, file type, size, and inserts attachment", async () => {
    const fd = new FormData();
    fd.append("files", new File(["a,b\n1,2"], "data.xlsx"));

    const res = await uploadWorkflowRunInput(fd);
    expect(res.ok).toBe(true);
    expect(mockUploadObject).toHaveBeenCalled();

    mockCheckRateLimit.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 30,
    });
    const rl = await uploadWorkflowRunInput(fd);
    expect(rl.ok).toBe(false);
    if (!rl.ok) expect(rl.error.code).toBe(ERROR_CODE.RATE_LIMIT);

    mockResolveMimeType.mockResolvedValueOnce("");
    const badType = await uploadWorkflowRunInput(fd);
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error.code).toBe(ERROR_CODE.UNSUPPORTED_FILE_TYPE);

    const bigFd = new FormData();
    const bigFile = new File(["x"], "huge.xlsx");
    Object.defineProperty(bigFile, "size", { value: 60 * 1024 * 1024 });
    bigFd.append("files", bigFile);
    const tooBig = await uploadWorkflowRunInput(bigFd);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error.code).toBe(ERROR_CODE.FILE_TOO_LARGE);
  });

  it("uploadWorkflowRunInput enforces 20-file cap, sanitises filenames, uses DB-first batch insert, and compensates on S3 failure (DB-07)", async () => {
    const emptyRes = await uploadWorkflowRunInput(new FormData());
    expect(emptyRes).toEqual({ ok: true, value: [] });

    const overCapFd = new FormData();
    for (let i = 0; i < 21; i++) {
      overCapFd.append("files", new File(["a"], `file-${i}.xlsx`));
    }
    const capRes = await uploadWorkflowRunInput(overCapFd);
    expect(capRes.ok).toBe(false);
    if (!capRes.ok) {
      expect(capRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }

    const nonFileFd = new FormData();
    nonFileFd.append("files", "not-a-file");
    const nonFileRes = await uploadWorkflowRunInput(nonFileFd);
    expect(nonFileRes.ok).toBe(false);
    if (!nonFileRes.ok) {
      expect(nonFileRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }

    const order: string[] = [];
    mockInsertReturning.mockImplementationOnce(async () => {
      order.push("db-insert");
      return [{ id: "att-1", name: "../evil file?.xlsx" }];
    });
    mockUploadObject.mockImplementationOnce(async (key: string) => {
      order.push("s3-upload");
      const filenamePart = key.slice(key.lastIndexOf("/") + 1);
      expect(filenamePart).not.toContain(" ");
      expect(filenamePart).not.toContain("?");
      expect(filenamePart).toContain("_evil_file_.xlsx");
    });

    const dirtyFd = new FormData();
    dirtyFd.append("files", new File(["a,b"], "../evil file?.xlsx"));
    const dirtyRes = await uploadWorkflowRunInput(dirtyFd);
    expect(dirtyRes.ok).toBe(true);
    expect(order).toEqual(["db-insert", "s3-upload"]);

    mockInsertReturning.mockResolvedValueOnce([
      { id: "att-fail-1", name: "a.xlsx" },
      { id: "att-fail-2", name: "b.xlsx" },
    ]);
    mockUploadObject
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("S3 outage"));

    const failFd = new FormData();
    failFd.append("files", new File(["a"], "a.xlsx"));
    failFd.append("files", new File(["b"], "b.xlsx"));
    const failRes = await uploadWorkflowRunInput(failFd);
    expect(failRes.ok).toBe(false);
    expect(mockDeleteWhere).toHaveBeenCalled();
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalled();
  });

  it("createWorkflowRun verifies inputAttachmentIds ownership and links attachment.workflowRunId in transaction (DB-07)", async () => {
    const ATT_1 = "33333333-3333-4333-8333-333333333333";
    const ATT_2 = "44444444-4444-4444-8444-444444444444";

    // Unowned or missing attachment -> NOT_FOUND without inserting workflowRun
    mockSelectWhere
      .mockResolvedValueOnce([]) // workflowNode
      .mockResolvedValueOnce([]) // workflowEdge
      .mockResolvedValueOnce([{ id: ATT_1 }]); // attachment ownership check: only 1 of 2 owned
    mockInsertValues.mockClear();

    const unownedRes = await createWorkflowRun({
      workflowId: WF_ID,
      inputAttachmentIds: [ATT_1, ATT_2],
    });
    expect(unownedRes.ok).toBe(false);
    if (!unownedRes.ok) {
      expect(unownedRes.error.code).toBe(ERROR_CODE.NOT_FOUND);
    }
    expect(mockInsertValues).not.toHaveBeenCalled();

    // Owned unattached attachments -> inserts workflowRun and sets attachment.workflowRunId
    mockSelectWhere
      .mockResolvedValueOnce([]) // workflowNode
      .mockResolvedValueOnce([]) // workflowEdge
      .mockResolvedValueOnce([{ id: ATT_1 }, { id: ATT_2 }]); // attachment ownership check
    mockInsertReturning.mockResolvedValueOnce([
      { id: RUN_ID, workflowId: WF_ID, userId: "user-1", status: "pending" },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([{ id: ATT_1 }, { id: ATT_2 }]);

    const okRes = await createWorkflowRun({
      workflowId: WF_ID,
      inputAttachmentIds: [ATT_1, ATT_2, ATT_1],
    });
    expect(okRes.ok).toBe(true);
    expect(mockDb.transaction).toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalledWith({ workflowRunId: RUN_ID });

    // Both SELECT and UPDATE predicates must enforce messageId IS NULL and workflowRunId IS NULL
    const dialect = new PgDialect();
    const selectPredicateSql = dialect.sqlToQuery(
      mockSelectWhere.mock.calls.at(-1)?.[0] as SQL,
    ).sql;
    const updatePredicateSql = dialect.sqlToQuery(
      mockUpdateWhere.mock.calls.at(-1)?.[0] as SQL,
    ).sql;
    expect(selectPredicateSql).toContain('"attachment"."message_id" is null');
    expect(selectPredicateSql).toContain('"attachment"."workflow_run_id" is null');
    expect(updatePredicateSql).toContain('"attachment"."message_id" is null');
    expect(updatePredicateSql).toContain('"attachment"."workflow_run_id" is null');

    // Concurrent claim race where UPDATE claims fewer rows than expected -> CONFLICT
    mockSelectWhere
      .mockResolvedValueOnce([]) // workflowNode
      .mockResolvedValueOnce([]) // workflowEdge
      .mockResolvedValueOnce([{ id: ATT_1 }, { id: ATT_2 }]);
    mockInsertReturning.mockResolvedValueOnce([
      { id: RUN_ID, workflowId: WF_ID, userId: "user-1", status: "pending" },
    ]);
    mockUpdateReturning.mockResolvedValueOnce([{ id: ATT_1 }]); // only 1 of 2 claimed

    const conflictRes = await createWorkflowRun({
      workflowId: WF_ID,
      inputAttachmentIds: [ATT_1, ATT_2],
    });
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.error.code).toBe(ERROR_CODE.CONFLICT);
    }
  });

  it("uploadWorkflowRunInput waits for all in-flight S3 uploads to settle before cleanup on partial failure", async () => {
    const events: string[] = [];
    mockInsertReturning.mockResolvedValueOnce([
      { id: "att-slow-1", name: "a.xlsx" },
      { id: "att-fast-fail", name: "b.xlsx" },
    ]);
    mockUploadObject
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            setTimeout(() => {
              events.push("slow-upload-settled");
              resolve();
            }, 15);
          }),
      )
      .mockRejectedValueOnce(new Error("S3 fast failure"));
    mockDeleteWhere.mockImplementationOnce(async () => {
      events.push("db-delete");
      return [];
    });
    mockSweepOrphanedAttachmentKeys.mockImplementationOnce(async () => {
      events.push("s3-sweep");
    });

    const fd = new FormData();
    fd.append("files", new File(["a"], "a.xlsx"));
    fd.append("files", new File(["b"], "b.xlsx"));

    const res = await uploadWorkflowRunInput(fd);
    expect(res.ok).toBe(false);
    expect(events).toEqual(["slow-upload-settled", "db-delete", "s3-sweep"]);
  });

  it("uploadWorkflowRunInput returns STORAGE_LIMIT_EXCEEDED without DB insert or S3 upload when locked quota check fails", async () => {
    mockLockAndCheckUserStorage.mockResolvedValueOnce(false);

    const fd = new FormData();
    fd.append("files", new File(["a"], "a.xlsx"));

    const res = await uploadWorkflowRunInput(fd);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: ERROR_CODE.STORAGE_LIMIT_EXCEEDED,
      }),
    });
    expect(mockLockAndCheckUserStorage).toHaveBeenCalledTimes(1);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
  });

  it("rejects non-UUID IDs in workflow-run actions, returns retryAfterSeconds on rate limit, and rejects >50 MB cumulative batch", async () => {
    for (const badRes of [
      await getWorkflowRun("bad-id"),
      await listWorkflowRuns("bad-id"),
      await startWorkflowRunAction("bad-id"),
      await getWorkflowRunRealtimeToken("bad-id"),
    ]) {
      expect(badRes.ok).toBe(false);
      if (!badRes.ok) {
        expect(badRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    }

    mockCheckRateLimit.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 42,
    });
    const fdRl = new FormData();
    fdRl.append("files", new File(["a"], "a.xlsx"));
    const rlRes = await uploadWorkflowRunInput(fdRl);
    expect(rlRes.ok).toBe(false);
    if (!rlRes.ok) {
      expect(rlRes.error).toEqual(
        expect.objectContaining({
          code: ERROR_CODE.RATE_LIMIT,
          retryAfterSeconds: 42,
        }),
      );
    }

    const batchFd = new FormData();
    const f1 = new File(["a"], "a.xlsx");
    const f2 = new File(["b"], "b.xlsx");
    Object.defineProperty(f1, "size", { value: 30 * 1024 * 1024 });
    Object.defineProperty(f2, "size", { value: 25 * 1024 * 1024 });
    batchFd.append("files", f1);
    batchFd.append("files", f2);
    const batchRes = await uploadWorkflowRunInput(batchFd);
    expect(batchRes.ok).toBe(false);
    if (!batchRes.ok) {
      expect(batchRes.error.code).toBe(ERROR_CODE.FILE_TOO_LARGE);
    }
  });

  it("cleanupUnclaimedWorkflowInputs validates IDs, deletes owned unclaimed attachments, and sweeps S3 keys", async () => {
    const ATT_UUID = "00000000-0000-4000-8000-0000000000a1";
    const badRes = await cleanupUnclaimedWorkflowInputs(["not-a-uuid"]);
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) expect(badRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    const emptyRes = await cleanupUnclaimedWorkflowInputs([]);
    expect(emptyRes).toEqual({ ok: true, value: { deletedIds: [] } });

    mockDeleteReturning.mockResolvedValueOnce([]);
    const noneRes = await cleanupUnclaimedWorkflowInputs([ATT_UUID]);
    expect(noneRes).toEqual({ ok: true, value: { deletedIds: [] } });
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();

    mockDeleteReturning.mockResolvedValueOnce([
      { id: ATT_UUID, key: "workflow-inputs/user-1/a.xlsx" },
    ]);
    const okRes = await cleanupUnclaimedWorkflowInputs([ATT_UUID, ATT_UUID]);
    expect(okRes).toEqual({ ok: true, value: { deletedIds: [ATT_UUID] } });
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "workflow-inputs/user-1/a.xlsx",
    ]);
  });

  it("createWorkflowRun rejects invalid persisted workflow graphs before creating a run", async () => {
    const loopNode = {
      id: "l1",
      workflowId: WF_ID,
      type: "loop",
      name: "Loop",
      position: { x: 0, y: 0 },
      data: { kind: "loop", variableName: "loop1", mode: "count", count: 2, maxIterations: 20 },
    };
    const nestedLoop = {
      ...loopNode,
      id: "l2",
      name: "Nested",
      data: { ...loopNode.data, variableName: "loop2" },
    };
    const badEdges = [
      {
        id: "e1",
        workflowId: WF_ID,
        sourceNodeId: "l1",
        targetNodeId: "l2",
        sourceHandle: "body",
        targetHandle: "main",
      },
    ];
    mockSelectWhere
      .mockResolvedValueOnce([loopNode, nestedLoop])
      .mockResolvedValueOnce(badEdges);

    const res = await createWorkflowRun({ workflowId: WF_ID });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      expect(res.error.message).toMatch(/nested loop/i);
    }
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  it("enforces RATE_LIMIT in startWorkflowRunAction", async () => {
    const rateLimit = await import("@/lib/rate-limit");
    const spy = vi
      .spyOn(rateLimit, "checkRateLimit")
      .mockReturnValueOnce({ allowed: false, retryAfterSeconds: 5 });
    const res = await startWorkflowRunAction(RUN_ID);
    spy.mockRestore();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe(ERROR_CODE.RATE_LIMIT);
  });
});
