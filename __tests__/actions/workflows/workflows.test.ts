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

const mockListSharedRows = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/list-shared-rows", () => ({
  listSharedRows: mockListSharedRows,
}));

const mockFilterOwnedKbIds = vi.hoisted(() => vi.fn());
vi.mock("@/lib/knowledgebase/filter-owned-kb-ids", () => ({
  filterOwnedKbIds: mockFilterOwnedKbIds,
}));

const mockValidateTargetSubagentIds = vi.hoisted(() => vi.fn());
const mockWithSubagentLinkLock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agents/validate-subagent-links", () => ({
  validateTargetSubagentIds: mockValidateTargetSubagentIds,
  withSubagentLinkLock: mockWithSubagentLinkLock,
}));

const mockSweepOrphanedAttachmentKeys = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
);
vi.mock("@/lib/storage/sweep-orphaned-attachment-keys", () => ({
  sweepOrphanedAttachmentKeys: mockSweepOrphanedAttachmentKeys,
}));

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockSelectOrderBy = vi.hoisted(() => vi.fn());
const mockSelectLimit = vi.hoisted(() => vi.fn());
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
      innerJoin: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: mockSelectWhere,
        })),
      })),
      where: (...args: unknown[]) => {
        const res = mockSelectWhere(...args);
        if (res && typeof (res as any).orderBy === "function") {
          return res;
        }
        return Object.assign(Promise.resolve(res), {
          for: () => Promise.resolve(res),
          orderBy: (...orderArgs: unknown[]) => {
            const orderRes = mockSelectOrderBy(...orderArgs);
            return Object.assign(Promise.resolve(orderRes), {
              limit: mockSelectLimit,
            });
          },
        });
      },
    })),
  })),
  selectDistinct: vi.fn(() => ({
    from: vi.fn(() => ({
      innerJoin: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: mockSelectWhere,
        })),
      })),
      where: mockSelectWhere,
    })),
  })),
  insert: vi.fn(() => ({ values: mockInsertValues })),
  update: vi.fn(() => ({ set: mockUpdateSet })),
  delete: vi.fn(() => ({ where: mockDeleteWhere })),
  transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(mockDb)),
}));

vi.mock("@/drizzle/db", () => ({ db: mockDb }));

import { createWorkflow } from "@/actions/workflows/create-workflow";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { getWorkflow } from "@/actions/workflows/get-workflow";
import { listWorkflows } from "@/actions/workflows/list-workflows";
import { regenerateWebhookSecret } from "@/actions/workflows/regenerate-webhook-secret";
import { renameWorkflow } from "@/actions/workflows/rename-workflow";
import { updateWorkflow } from "@/actions/workflows/update-workflow";
import {
  createWorkflowRunSchema,
  createWorkflowSchema,
  updateWorkflowSchema,
} from "@/schemas/workflows/workflow";

const WF_ID = "11111111-1111-4111-8111-111111111111";
const SUB_ID = "33333333-3333-4333-8333-333333333333";

const sampleRow = {
  id: WF_ID,
  userId: "user-1",
  name: "My DAG",
  description: null,
  globalContext: null,
  modelId: null,
  tools: [],
  skillMode: "dynamic" as const,
  skillIds: [],
  knowledgeBaseIds: [],
  subagentIds: [],
  requiresFileUpload: false,
  canvasConfig: {
    enabled: true,
    allowedTypes: ["markdown", "spreadsheet", "html", "mermaid"],
    defaultType: "any",
  },
  approvalConfig: {
    defaultReviewGate: "none" as const,
    toolApprovalMode: "auto" as const,
    autoApprovedTools: [],
  },
  webhookSecret: "sec-123",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("Workflow Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: "user-1" },
    });
    mockListSharedRows.mockResolvedValue([]);
    mockFilterOwnedKbIds.mockResolvedValue([]);
    mockValidateTargetSubagentIds.mockResolvedValue({ ok: true, value: undefined });
    mockWithSubagentLinkLock.mockImplementation(
      async (_uid: string, fn: (tx: unknown) => Promise<unknown>) => fn(mockDb),
    );
    mockInsertReturning.mockResolvedValue([sampleRow]);
    mockUpdateReturning.mockResolvedValue([sampleRow]);
    mockDeleteReturning.mockResolvedValue([{ id: WF_ID }]);
    mockSelectWhere.mockResolvedValue([]);
    mockSelectOrderBy.mockResolvedValue([]);
    mockSelectLimit.mockResolvedValue([]);
  });

  it("createWorkflow creates default nodes/edges, validates cycles, KB ownership, and subagent links", async () => {
    const res = await createWorkflow({ name: "My DAG" });
    expect(res.ok).toBe(true);
    expect(mockDb.transaction).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalled();

    // Invalid input
    const bad = await createWorkflow({ name: "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    // Cycle check
    const cycleRes = await createWorkflow({
      name: "Cyclic",
      nodes: [
        {
          id: "a",
          type: "ai_step",
          name: "A",
          position: { x: 0, y: 0 },
          data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false },
        },
        {
          id: "b",
          type: "ai_step",
          name: "B",
          position: { x: 100, y: 0 },
          data: { kind: "ai_step", variableName: "b", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false },
        },
      ],
      edges: [
        { id: "e1", sourceNodeId: "a", targetNodeId: "b", sourceHandle: "main", targetHandle: "main" },
        { id: "e2", sourceNodeId: "b", targetNodeId: "a", sourceHandle: "main", targetHandle: "main" },
      ],
    });
    expect(cycleRes.ok).toBe(false);

    // Unowned KB rejection
    mockFilterOwnedKbIds.mockResolvedValueOnce([]);
    const badKb = await createWorkflow({
      name: "Bad KB",
      knowledgeBaseIds: ["kb-foreign"],
    });
    expect(badKb.ok).toBe(false);
    if (!badKb.ok) expect(badKb.error.code).toBe(ERROR_CODE.FORBIDDEN);

    // Subagent failure (valid UUID triggers server ownership/cycle check)
    mockValidateTargetSubagentIds.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INVALID_INPUT, message: "Invalid subagent" },
    });
    const badSub = await createWorkflow({
      name: "Bad Sub",
      subagentIds: [SUB_ID],
    });
    expect(badSub.ok).toBe(false);

    // Custom empty nodes, owned KB, valid subagent links, explicit skill config
    mockFilterOwnedKbIds.mockResolvedValueOnce(["kb-owned"]);
    const fullCreate = await createWorkflow({
      name: "Custom Empty Graph",
      description: "Desc",
      globalContext: "Ctx",
      modelId: "gpt-4o",
      skillMode: "specific",
      skillIds: ["sk-1"],
      knowledgeBaseIds: ["kb-owned"],
      subagentIds: [SUB_ID],
      nodes: [],
    });
    expect(fullCreate.ok).toBe(true);
  });

  it("updateWorkflow validates cycles, replaces nodes/edges atomically, and handles not found", async () => {
    mockFilterOwnedKbIds.mockResolvedValueOnce(["kb-1"]);
    const res = await updateWorkflow(WF_ID, {
      name: "Updated",
      description: "New desc",
      globalContext: "Global",
      modelId: "gpt-4o",
      tools: ["t1"],
      skillMode: "specific",
      skillIds: ["sk-1"],
      knowledgeBaseIds: ["kb-1"],
      subagentIds: [SUB_ID],
      requiresFileUpload: true,
      canvasConfig: { enabled: false, allowedTypes: ["markdown"], defaultType: "markdown" },
      approvalConfig: { defaultReviewGate: "before", toolApprovalMode: "ask", autoApprovedTools: ["t1"] },
      nodes: [
        {
          id: "n1",
          type: "manual_trigger",
          name: "Start",
          position: { x: 0, y: 0 },
          data: { kind: "manual_trigger", variableName: "trigger" },
        },
        {
          id: "n2",
          type: "ai_step",
          name: "Run",
          position: { x: 200, y: 0 },
          data: { kind: "ai_step", variableName: "step1", prompt: "Hi", mcpServerIds: [], toolIds: [], requiresReview: false },
        },
      ],
      edges: [
        { id: "e1", sourceNodeId: "n1", targetNodeId: "n2", sourceHandle: "main", targetHandle: "main" },
      ],
    });
    expect(res.ok).toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalled();

    // Update invalid schema
    const badUpdate = await updateWorkflow(WF_ID, { name: "" });
    expect(badUpdate.ok).toBe(false);

    // Update cycle without edges field
    const cycleUpd = await updateWorkflow(WF_ID, {
      nodes: [
        { id: "a", type: "ai_step", name: "A", position: { x: 0, y: 0 }, data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
      ],
    });
    expect(cycleUpd.ok).toBe(true);

    const cyclicNodesUpd = await updateWorkflow(WF_ID, {
      nodes: [
        { id: "a", type: "ai_step", name: "A", position: { x: 0, y: 0 }, data: { kind: "ai_step", variableName: "a", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
        { id: "b", type: "ai_step", name: "B", position: { x: 100, y: 0 }, data: { kind: "ai_step", variableName: "b", prompt: "", mcpServerIds: [], toolIds: [], requiresReview: false } },
      ],
      edges: [
        { id: "e1", sourceNodeId: "a", targetNodeId: "b", sourceHandle: "main", targetHandle: "main" },
        { id: "e2", sourceNodeId: "b", targetNodeId: "a", sourceHandle: "main", targetHandle: "main" },
      ],
    });
    expect(cyclicNodesUpd.ok).toBe(false);

    // Update empty nodes list & empty knowledgeBaseIds
    const emptyNodesUpd = await updateWorkflow(WF_ID, {
      reasoningEffort: "high",
      nodes: [],
      knowledgeBaseIds: [],
    });
    expect(emptyNodesUpd.ok).toBe(true);

    // Update unowned KB
    mockFilterOwnedKbIds.mockResolvedValueOnce([]);
    const unownedKbUpd = await updateWorkflow(WF_ID, {
      knowledgeBaseIds: ["kb-foreign"],
    });
    expect(unownedKbUpd.ok).toBe(false);
    if (!unownedKbUpd.ok) expect(unownedKbUpd.error.code).toBe(ERROR_CODE.FORBIDDEN);

    // Update invalid subagent links
    mockValidateTargetSubagentIds.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Bad subagent" },
    });
    const badSubUpd = await updateWorkflow(WF_ID, { subagentIds: [SUB_ID] });
    expect(badSubUpd.ok).toBe(false);

    // Update only name (validated.nodes === undefined, row present)
    const updNameOnly = await updateWorkflow(WF_ID, { name: "OnlyName" });
    expect(updNameOnly.ok).toBe(true);

    mockUpdateReturning.mockResolvedValueOnce([]);
    const missing = await updateWorkflow(WF_ID, { name: "Missing" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe(ERROR_CODE.NOT_FOUND);
  });

  it("getWorkflow returns workflow with nodes and edges or NOT_FOUND", async () => {
    mockSelectWhere
      .mockResolvedValueOnce([{ ...sampleRow, tools: null, skillIds: null, knowledgeBaseIds: null, subagentIds: null }])
      .mockResolvedValueOnce([{ id: "n1", workflowId: WF_ID, type: "manual_trigger", name: "Start", position: { x: 0, y: 0 }, data: { kind: "manual_trigger", variableName: "trigger" } }])
      .mockResolvedValueOnce([{ id: "e1", workflowId: WF_ID, sourceNodeId: "n1", targetNodeId: "n1", sourceHandle: "main", targetHandle: "main" }]);

    const res = await getWorkflow(WF_ID);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.nodes).toHaveLength(1);
      expect(res.value.edges).toHaveLength(1);
    }

    mockSelectWhere.mockResolvedValueOnce([]);
    const missing = await getWorkflow(WF_ID);
    expect(missing.ok).toBe(false);
  });

  it("listWorkflows returns workflows enriched with nodeCount and trigger flags", async () => {
    mockSelectLimit.mockResolvedValueOnce([]);
    const emptyList = await listWorkflows();
    expect(emptyList).toEqual({ ok: true, value: [] });

    mockSelectLimit.mockResolvedValueOnce([
      sampleRow,
      { ...sampleRow, id: "22222222-2222-4222-8222-222222222222", tools: null, skillIds: null, knowledgeBaseIds: null, subagentIds: null },
    ]);
    mockSelectWhere
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { workflowId: WF_ID, type: "manual_trigger" },
        { workflowId: WF_ID, type: "webhook_trigger" },
        { workflowId: WF_ID, type: "schedule_trigger" },
      ]);

    const res = await listWorkflows();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value[0].nodeCount).toBe(3);
      expect(res.value[0].hasManualTrigger).toBe(true);
      expect(res.value[0].hasWebhookTrigger).toBe(true);
      expect(res.value[0].hasScheduleTrigger).toBe(true);
      expect(res.value[1].nodeCount).toBe(0);
    }
  });

  it("renameWorkflow, deleteWorkflow, and regenerateWebhookSecret handle valid and missing workflows", async () => {
    const ren = await renameWorkflow(WF_ID, { name: "Renamed" });
    expect(ren.ok).toBe(true);

    mockUpdateReturning.mockResolvedValueOnce([]);
    const missRen = await renameWorkflow(WF_ID, { name: "Renamed" });
    expect(missRen.ok).toBe(false);

    const badRen = await renameWorkflow(WF_ID, { name: "" });
    expect(badRen.ok).toBe(false);

    mockUpdateReturning.mockResolvedValueOnce([
      { webhookSecret: "a".repeat(64) },
    ]);
    const regen = await regenerateWebhookSecret(WF_ID);
    expect(regen.ok).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        webhookSecret: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );

    mockUpdateReturning.mockResolvedValueOnce([]);
    const missRegen = await regenerateWebhookSecret(WF_ID);
    expect(missRegen.ok).toBe(false);

    mockSelectWhere
      .mockResolvedValueOnce([{ id: WF_ID }])
      .mockResolvedValueOnce([{ key: "attachments/u/chat-1.png" }])
      .mockResolvedValueOnce([
        { id: "run-1", status: "running" },
        { id: "run-2", status: "completed" },
        { id: "run-3", status: "awaiting_review" },
      ])
      .mockResolvedValueOnce([{ key: "workflow-outputs/u/out-1.xlsx" }]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: WF_ID }]);
    const del = await deleteWorkflow(WF_ID);
    expect(del.ok).toBe(true);
    expect(mockSweepOrphanedAttachmentKeys).toHaveBeenCalledWith([
      "attachments/u/chat-1.png",
      "workflow-outputs/u/out-1.xlsx",
    ]);
    expect(inngest.send).toHaveBeenCalledWith([
      { name: "workflows/run.cancel", data: { runId: "run-1" } },
      { name: "workflows/run.cancel", data: { runId: "run-3" } },
    ]);

    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest down"));
    mockSelectWhere
      .mockResolvedValueOnce([{ id: WF_ID }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "run-4", status: "pending" }])
      .mockResolvedValueOnce([]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: WF_ID }]);
    const delInngestDown = await deleteWorkflow(WF_ID);
    expect(delInngestDown.ok).toBe(true);

    vi.mocked(inngest.send).mockRejectedValueOnce("raw-string-err");
    mockSelectWhere
      .mockResolvedValueOnce([{ id: WF_ID }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "run-4b", status: "pending" }])
      .mockResolvedValueOnce([]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: WF_ID }]);
    const delInngestStringErr = await deleteWorkflow(WF_ID);
    expect(delInngestStringErr.ok).toBe(true);

    vi.mocked(inngest.send).mockClear();
    mockSelectWhere
      .mockResolvedValueOnce([{ id: WF_ID }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "run-5", status: "completed" }])
      .mockResolvedValueOnce([]);
    mockDeleteReturning.mockResolvedValueOnce([{ id: WF_ID }]);
    const delCompletedOnly = await deleteWorkflow(WF_ID);
    expect(delCompletedOnly.ok).toBe(true);
    expect(inngest.send).not.toHaveBeenCalled();

    mockSweepOrphanedAttachmentKeys.mockClear();
    mockSelectWhere.mockResolvedValueOnce([]);
    const delMiss = await deleteWorkflow(WF_ID);
    expect(delMiss.ok).toBe(false);
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();

    mockSelectWhere
      .mockResolvedValueOnce([{ id: WF_ID }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    mockDeleteReturning.mockResolvedValueOnce([]);
    const delRaceMiss = await deleteWorkflow(WF_ID);
    expect(delRaceMiss.ok).toBe(false);
    expect(mockSweepOrphanedAttachmentKeys).not.toHaveBeenCalled();
  });

  it("rejects dangling edge endpoints and foreign node knowledgeBaseIds in createWorkflow and updateWorkflow", async () => {
    const danglingCreate = await createWorkflow({
      name: "Bad Edges",
      nodes: [
        {
          id: "n1",
          type: "manual_trigger",
          name: "Trigger",
          position: { x: 0, y: 0 },
          data: { kind: "manual_trigger", variableName: "trigger" },
        },
      ],
      edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "missing" }],
    });
    expect(danglingCreate.ok).toBe(false);
    if (!danglingCreate.ok) expect(danglingCreate.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    const danglingUpdate = await updateWorkflow(WF_ID, {
      nodes: [
        {
          id: "n1",
          type: "manual_trigger",
          name: "Trigger",
          position: { x: 0, y: 0 },
          data: { kind: "manual_trigger", variableName: "trigger" },
        },
      ],
      edges: [{ id: "e1", sourceNodeId: "missing", targetNodeId: "n1" }],
    });
    expect(danglingUpdate.ok).toBe(false);
    if (!danglingUpdate.ok) expect(danglingUpdate.error.code).toBe(ERROR_CODE.INVALID_INPUT);

    mockFilterOwnedKbIds.mockResolvedValueOnce([]);
    const foreignStepKbCreate = await createWorkflow({
      name: "Foreign Step KB",
      nodes: [
        {
          id: "n2",
          type: "ai_step",
          name: "Step",
          position: { x: 0, y: 0 },
          data: {
            kind: "ai_step",
            variableName: "step1",
            prompt: "Run",
            mcpServerIds: [],
            toolIds: [],
            knowledgeBaseIds: ["kb-foreign"],
            requiresReview: false,
          },
        },
      ],
      edges: [],
    });
    expect(foreignStepKbCreate.ok).toBe(false);
    if (!foreignStepKbCreate.ok) expect(foreignStepKbCreate.error.code).toBe(ERROR_CODE.FORBIDDEN);

    mockFilterOwnedKbIds.mockResolvedValueOnce([]);
    const foreignStepKbUpdate = await updateWorkflow(WF_ID, {
      nodes: [
        {
          id: "n2",
          type: "ai_step",
          name: "Step",
          position: { x: 0, y: 0 },
          data: {
            kind: "ai_step",
            variableName: "step1",
            prompt: "Run",
            mcpServerIds: [],
            toolIds: [],
            knowledgeBaseIds: ["kb-foreign"],
            requiresReview: false,
          },
        },
      ],
      edges: [],
    });
    expect(foreignStepKbUpdate.ok).toBe(false);
    if (!foreignStepKbUpdate.ok) expect(foreignStepKbUpdate.error.code).toBe(ERROR_CODE.FORBIDDEN);
  });

  it("rejects non-UUID IDs in workflow actions and omits webhookSecret from listWorkflows", async () => {
    for (const badRes of [
      await getWorkflow("bad-id"),
      await updateWorkflow("bad-id", { name: "X" }),
      await deleteWorkflow("bad-id"),
      await renameWorkflow("bad-id", { name: "X" }),
      await regenerateWebhookSecret("bad-id"),
    ]) {
      expect(badRes.ok).toBe(false);
      if (!badRes.ok) {
        expect(badRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    }

    mockSelectLimit
      .mockResolvedValueOnce([{ id: WF_ID, userId: "user-1", name: "WF", webhookSecret: "sec", tools: [], skillMode: "dynamic", skillIds: [], knowledgeBaseIds: [], subagentIds: [], requiresFileUpload: false, canvasConfig: {}, approvalConfig: {}, createdAt: new Date(), updatedAt: new Date() }])
      .mockResolvedValueOnce([]);
    const listed = await listWorkflows();
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.value[0]).not.toHaveProperty("webhookSecret");
    }

    expect(
      createWorkflowSchema.safeParse({
        name: "BadKind",
        description: null,
        nodes: [
          {
            id: "n1",
            type: "manual_trigger",
            name: "N1",
            position: { x: 0, y: 0 },
            data: { kind: "webhook_trigger", variableName: "v1" },
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      createWorkflowSchema.safeParse({
        name: "DupVar",
        description: null,
        nodes: [
          {
            id: "n1",
            type: "manual_trigger",
            name: "N1",
            position: { x: 0, y: 0 },
            data: { kind: "manual_trigger", variableName: "dup" },
          },
          {
            id: "n2",
            type: "manual_trigger",
            name: "N2",
            position: { x: 10, y: 0 },
            data: { kind: "manual_trigger", variableName: "dup" },
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      updateWorkflowSchema.safeParse({
        edges: [{ id: "e1", sourceNodeId: "n1", targetNodeId: "n2" }],
      }).success,
    ).toBe(false);

    expect(
      createWorkflowRunSchema.safeParse({
        workflowId: WF_ID,
        initialData: { huge: "x".repeat(256 * 1024 + 1) },
      }).success,
    ).toBe(false);
  });

  it("enforces sharing access checks and strips webhookSecret for non-owners", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });
    expect(await getWorkflow(WF_ID)).toEqual({
      ok: false,
      error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
    });

    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "viewer", ownerId: "owner-1" },
    });
    mockSelectWhere
      .mockResolvedValueOnce([{ ...sampleRow, userId: "owner-1" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ name: "Alex" }]);
    const sharedGet = await getWorkflow(WF_ID);
    expect(sharedGet.ok).toBe(true);
    if (sharedGet.ok) {
      expect(sharedGet.value.webhookSecret).toBeNull();
      expect(sharedGet.value.access).toEqual({
        role: "viewer",
        ownerId: "owner-1",
        ownerName: "Alex",
      });
    }

    mockSelectLimit.mockResolvedValueOnce([]);
    mockListSharedRows.mockResolvedValueOnce([
      {
        entity: { ...sampleRow, userId: "owner-1" },
        access: { role: "user", ownerId: "owner-1", ownerName: "Alex" },
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);
    const sharedList = await listWorkflows();
    expect(sharedList.ok).toBe(true);
    if (sharedList.ok) {
      expect(sharedList.value).toHaveLength(1);
      expect(sharedList.value[0].access).toEqual({
        role: "user",
        ownerId: "owner-1",
        ownerName: "Alex",
      });
      expect("webhookSecret" in sharedList.value[0]).toBe(false);
    }

    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "viewer", ownerId: "owner-missing" },
    });
    mockSelectWhere
      .mockResolvedValueOnce([{ ...sampleRow, userId: "owner-missing" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const unknownOwnerGet = await getWorkflow(WF_ID);
    expect(unknownOwnerGet.ok).toBe(true);
    if (unknownOwnerGet.ok) {
      expect(unknownOwnerGet.value.access?.ownerName).toBe("Unknown");
    }

    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Forbidden" },
    });
    expect(await renameWorkflow(WF_ID, { name: "No" })).toEqual({
      ok: false,
      error: { code: ERROR_CODE.FORBIDDEN, message: "Forbidden" },
    });
  });
});
