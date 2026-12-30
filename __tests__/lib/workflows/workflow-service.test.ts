import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import * as graphPersistence from "@/lib/workflows/workflow-graph-persistence";

const {
  mockRequireAccess,
  mockInsertReturning,
  mockInsertValues,
  mockUpdateReturning,
  mockUpdateWhere,
  mockUpdateSet,
  mockDeleteWhere,
  mockSelectWhere,
  mockAssertWorkflowAgentsOwned,
  mockAssertWorkflowKbsOwned,
  mockSyncWorkflowSchedules,
  mockValidateTargetSubagentIds,
  mockWithSubagentLinkLock,
  mockDb,
} = vi.hoisted(() => {
  const mockRequireAccess = vi.fn();
  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi.fn(() => ({ returning: mockInsertReturning }));
  const mockUpdateReturning = vi.fn();
  const mockUpdateWhere = vi.fn(() => ({ returning: mockUpdateReturning }));
  const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
  const mockDeleteWhere = vi.fn();
  const mockSelectWhere = vi.fn().mockResolvedValue([]);
  const mockAssertWorkflowAgentsOwned = vi.fn();
  const mockAssertWorkflowKbsOwned = vi.fn();
  const mockSyncWorkflowSchedules = vi.fn().mockResolvedValue(undefined);
  const mockValidateTargetSubagentIds = vi.fn();
  const mockWithSubagentLinkLock = vi.fn();
  const mockDb = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: mockSelectWhere })),
    })),
    insert: vi.fn(() => ({ values: mockInsertValues })),
    update: vi.fn(() => ({ set: mockUpdateSet })),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
    transaction: vi.fn(async (cb: (tx: typeof mockDb) => Promise<unknown>) =>
      cb(mockDb),
    ),
  };
  return {
    mockRequireAccess,
    mockInsertReturning,
    mockInsertValues,
    mockUpdateReturning,
    mockUpdateWhere,
    mockUpdateSet,
    mockDeleteWhere,
    mockSelectWhere,
    mockAssertWorkflowAgentsOwned,
    mockAssertWorkflowKbsOwned,
    mockSyncWorkflowSchedules,
    mockValidateTargetSubagentIds,
    mockWithSubagentLinkLock,
    mockDb,
  };
});

vi.mock("@/drizzle/db", () => ({ db: mockDb }));
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: (...args: unknown[]) => mockRequireAccess(...args),
}));
vi.mock("@/lib/workflows/assert-workflow-agents-owned", () => ({
  assertWorkflowAgentsOwned: (...args: unknown[]) =>
    mockAssertWorkflowAgentsOwned(...args),
}));
vi.mock("@/lib/workflows/assert-workflow-kbs-owned", () => ({
  assertWorkflowKbsOwned: (...args: unknown[]) =>
    mockAssertWorkflowKbsOwned(...args),
}));
vi.mock("@/lib/workflows/sync-workflow-schedules", () => ({
  syncWorkflowSchedules: (...args: unknown[]) =>
    mockSyncWorkflowSchedules(...args),
}));
vi.mock("@/lib/agents/validate-subagent-links", () => ({
  validateTargetSubagentIds: (...args: unknown[]) =>
    mockValidateTargetSubagentIds(...args),
  withSubagentLinkLock: (...args: unknown[]) =>
    mockWithSubagentLinkLock(...args),
}));

import {
  createWorkflowForUser,
  updateWorkflowForUser,
} from "@/lib/workflows/workflow-service";

const USER_ID = "user-1";
const WF_ID = "11111111-1111-4111-8111-111111111111";
const NODE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NODE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EDGE_AB = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SUB_ID = "33333333-3333-4333-8333-333333333333";

const SAMPLE_WF = {
  id: WF_ID,
  userId: USER_ID,
  name: "My DAG",
  description: null,
  globalContext: null,
  modelId: null,
  reasoningEffort: null,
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
  webhookSecret: "sec",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("workflow-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAccess.mockResolvedValue({
      ok: true,
      value: { role: "owner", ownerId: USER_ID },
    });
    mockAssertWorkflowAgentsOwned.mockResolvedValue(true);
    mockAssertWorkflowKbsOwned.mockResolvedValue(true);
    mockValidateTargetSubagentIds.mockResolvedValue({ ok: true, value: true });
    mockWithSubagentLinkLock.mockImplementation(
      async (_uid: string, cb: (tx: typeof mockDb) => Promise<unknown>) =>
        cb(mockDb),
    );
  });

  describe("createWorkflowForUser", () => {
    it("creates a workflow with default graph", async () => {
      mockInsertReturning.mockResolvedValueOnce([SAMPLE_WF]);

      const res = await createWorkflowForUser(USER_ID, { name: "My DAG" });

      expect(res).toEqual({ ok: true, value: SAMPLE_WF });
      expect(mockDb.insert).toHaveBeenCalledTimes(3); // workflow + nodes + edges
    });

    it("rejects invalid schema input with formatted first issue as message", async () => {
      const res = await createWorkflowForUser(USER_ID, { name: "" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: ERROR_CODE.INVALID_INPUT,
          message: expect.stringContaining("name:"),
          issues: expect.arrayContaining([expect.stringContaining("name:")]),
        }),
      });
    });

    it("rejects dangling edge endpoints and DAG cycles", async () => {
      const badEdge = await createWorkflowForUser(USER_ID, {
        name: "Bad",
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });
      expect(badEdge).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.INVALID_INPUT }),
      });

      const cycle = await createWorkflowForUser(USER_ID, {
        name: "Cycle",
        nodes: [
          {
            id: NODE_A,
            type: "ai_step",
            name: "A",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "a",
              prompt: "do a",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
          {
            id: NODE_B,
            type: "ai_step",
            name: "B",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "b",
              prompt: "do b",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
          {
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
            sourceNodeId: NODE_B,
            targetNodeId: NODE_A,
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });
      expect(cycle).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.INVALID_INPUT }),
      });
    });

    it("rejects unowned KBs with FORBIDDEN", async () => {
      mockAssertWorkflowKbsOwned.mockResolvedValueOnce(false);
      const res = await createWorkflowForUser(USER_ID, {
        name: "WF",
        knowledgeBaseIds: ["22222222-2222-4222-8222-222222222222"],
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.FORBIDDEN }),
      });
    });

    it("rejects unowned node agents with FORBIDDEN", async () => {
      mockAssertWorkflowAgentsOwned.mockResolvedValueOnce(false);
      const res = await createWorkflowForUser(USER_ID, {
        name: "WF",
        nodes: [
          {
            id: NODE_A,
            type: "ai_step",
            name: "Step",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              agentId: "44444444-4444-4444-8444-444444444444",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.FORBIDDEN }),
      });
    });

    it("validates subagentIds under lock", async () => {
      mockValidateTargetSubagentIds.mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INVALID_INPUT, message: "Bad subagent" },
      });
      const failRes = await createWorkflowForUser(USER_ID, {
        name: "WF",
        subagentIds: [SUB_ID],
      });
      expect(failRes.ok).toBe(false);

      mockValidateTargetSubagentIds.mockResolvedValueOnce({
        ok: true,
        value: true,
      });
      mockInsertReturning.mockResolvedValueOnce([SAMPLE_WF]);
      const okRes = await createWorkflowForUser(USER_ID, {
        name: "WF",
        nodes: [],
        subagentIds: [SUB_ID],
      });
      expect(okRes).toEqual({ ok: true, value: SAMPLE_WF });
    });
  });

  describe("updateWorkflowForUser", () => {
    it.each([undefined, []])("does not write when transaction remapping fails (edges: %s)", async (edges) => {
      const original = graphPersistence.remapWorkflowGraphIds;
      const spy = vi.spyOn(graphPersistence, "remapWorkflowGraphIds");
      spy.mockImplementationOnce(original).mockReturnValueOnce({ ok: false, error: { code: ERROR_CODE.INVALID_INPUT, message: "remapping failed" } });
      const node = { id: NODE_A, type: "manual_trigger" as const, name: "Trigger", position: { x: 0, y: 0 }, data: { kind: "manual_trigger" as const, variableName: "trigger", requiresFileUpload: false } };
      try {
        expect(await updateWorkflowForUser(USER_ID, WF_ID, { nodes: [node], edges })).toEqual({ ok: false, error: { code: ERROR_CODE.INVALID_INPUT, message: "remapping failed" } });
        expect(mockDb.update).not.toHaveBeenCalled();
        expect(mockDb.delete).not.toHaveBeenCalled();
        expect(mockInsertValues).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });
    it("rejects duplicate node IDs on update", async () => {
      const node = { id: NODE_A, type: "manual_trigger" as const, name: "Trigger", position: { x: 0, y: 0 }, data: { kind: "manual_trigger" as const, variableName: "trigger", requiresFileUpload: false } };
      const result = await updateWorkflowForUser(USER_ID, WF_ID, { nodes: [node, node], edges: [] });
      expect(result).toMatchObject({ ok: false, error: { code: ERROR_CODE.INVALID_INPUT } });
    });

    it("rejects duplicate edge IDs on update", async () => {
      const trigger = { id: NODE_A, type: "manual_trigger" as const, name: "Trigger", position: { x: 0, y: 0 }, data: { kind: "manual_trigger" as const, variableName: "trigger", requiresFileUpload: false } };
      const step = (id: string, variableName: string) => ({ id, type: "ai_step" as const, name: variableName, position: { x: 0, y: 0 }, data: { kind: "ai_step" as const, variableName, prompt: "Run", mcpServerIds: [], toolIds: [], requiresReview: false } });
      const edge = (targetNodeId: string) => ({ id: EDGE_AB, sourceNodeId: NODE_A, targetNodeId, sourceHandle: "main", targetHandle: "main" });
      const result = await updateWorkflowForUser(USER_ID, WF_ID, { nodes: [trigger, step(NODE_B, "one"), step("third", "two")], edges: [edge(NODE_B), edge("third")] });
      expect(result).toMatchObject({ ok: false, error: { message: "Duplicate edge IDs are not allowed in a workflow graph" } });
    });
    it("rejects invalid schema input with formatted first issue as message", async () => {
      const res = await updateWorkflowForUser(USER_ID, WF_ID, { name: "" });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: ERROR_CODE.INVALID_INPUT,
          message: expect.stringContaining("name:"),
          issues: expect.arrayContaining([expect.stringContaining("name:")]),
        }),
      });
    });

    it("rejects dangling edges and cycles on update", async () => {
      const badEdge = await updateWorkflowForUser(USER_ID, WF_ID, {
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });
      expect(badEdge.ok).toBe(false);
    });

    it("rejects unowned KBs on update", async () => {
      mockAssertWorkflowKbsOwned.mockResolvedValueOnce(false);
      const res = await updateWorkflowForUser(USER_ID, WF_ID, {
        name: "Updated",
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.FORBIDDEN }),
      });
    });

    it("rejects unowned node agents on update", async () => {
      mockAssertWorkflowAgentsOwned.mockResolvedValueOnce(false);
      const res = await updateWorkflowForUser(USER_ID, WF_ID, {
        nodes: [
          {
            id: NODE_A,
            type: "ai_step",
            name: "Step",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              agentId: "44444444-4444-4444-8444-444444444444",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.FORBIDDEN }),
      });
    });

    it("returns NOT_FOUND when workflow is missing", async () => {
      mockUpdateReturning.mockResolvedValueOnce([]);
      const res = await updateWorkflowForUser(USER_ID, WF_ID, {
        name: "Updated",
      });
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({ code: ERROR_CODE.NOT_FOUND }),
      });
    });

    it("atomically replaces nodes and edges inside transaction under subagent lock", async () => {
      mockValidateTargetSubagentIds.mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INVALID_INPUT, message: "Bad subagent" },
      });
      const failRes = await updateWorkflowForUser(USER_ID, WF_ID, {
        subagentIds: [SUB_ID],
      });
      expect(failRes.ok).toBe(false);

      mockValidateTargetSubagentIds.mockResolvedValueOnce({
        ok: true,
        value: true,
      });
      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);

      const okRes = await updateWorkflowForUser(USER_ID, WF_ID, {
        name: "Updated",
        description: "Desc",
        globalContext: "Ctx",
        modelId: "m1",
        reasoningEffort: "low",
        tools: ["t1"],
        skillMode: "specific",
        skillIds: ["s1"],
        knowledgeBaseIds: [],
        subagentIds: [SUB_ID],
        requiresFileUpload: true,
        canvasConfig: SAMPLE_WF.canvasConfig,
        approvalConfig: SAMPLE_WF.approvalConfig,
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: false,
            },
          },
          {
            id: NODE_B,
            type: "ai_step",
            name: "Step",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });
      expect(okRes).toEqual({ ok: true, value: SAMPLE_WF });
      expect(mockDb.delete).toHaveBeenCalledTimes(2);
      expect(mockDb.insert).toHaveBeenCalledTimes(2);

      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);
      const nodesOnlyRes = await updateWorkflowForUser(USER_ID, WF_ID, {
        nodes: [],
      });
      expect(nodesOnlyRes).toEqual({ ok: true, value: SAMPLE_WF });

      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);
      const metaOnlyRes = await updateWorkflowForUser(USER_ID, WF_ID, {
        name: "Meta only",
      });
      expect(metaOnlyRes).toEqual({ ok: true, value: SAMPLE_WF });
    });

    it("remaps all node and edge IDs on create and rejects intra-graph duplicates", async () => {
      mockInsertReturning.mockResolvedValueOnce([SAMPLE_WF]);

      const res = await createWorkflowForUser(USER_ID, {
        name: "Remapped DAG",
        nodes: [
          {
            id: "initial-trigger",
            type: "manual_trigger",
            name: "Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: false,
            },
          },
          {
            id: "initial-step",
            type: "ai_step",
            name: "Step",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [
          {
            id: "initial-edge",
            sourceNodeId: "initial-trigger",
            targetNodeId: "initial-step",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });

      expect(res).toEqual({ ok: true, value: SAMPLE_WF });
      const insertedNodes = mockInsertValues.mock.calls[1]?.[0] as Array<{
        id: string;
      }>;
      const insertedEdges = mockInsertValues.mock.calls[2]?.[0] as Array<{
        id: string;
        sourceNodeId: string;
        targetNodeId: string;
      }>;
      expect(insertedNodes[0].id).not.toBe("initial-trigger");
      expect(insertedNodes[1].id).not.toBe("initial-step");
      expect(insertedEdges[0].id).not.toBe("initial-edge");
      expect(insertedEdges[0].sourceNodeId).toBe(insertedNodes[0].id);
      expect(insertedEdges[0].targetNodeId).toBe(insertedNodes[1].id);

      const dupNodeRes = await createWorkflowForUser(USER_ID, {
        name: "Dup Node DAG",
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "T1",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "t1",
              requiresFileUpload: false,
            },
          },
          {
            id: NODE_A,
            type: "ai_step",
            name: "S1",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "s1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [],
      });
      expect(dupNodeRes.ok).toBe(false);
      if (!dupNodeRes.ok) {
        expect(dupNodeRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }

      const dupEdgeRes = await createWorkflowForUser(USER_ID, {
        name: "Dup Edge DAG",
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "T1",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "t1",
              requiresFileUpload: false,
            },
          },
          {
            id: NODE_B,
            type: "ai_step",
            name: "S1",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "s1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: NODE_B,
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });
      expect(dupEdgeRes.ok).toBe(false);
      if (!dupEdgeRes.ok) {
        expect(dupEdgeRes.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("preserves owned node/edge IDs and remaps foreign IDs on update", async () => {
      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);
      mockSelectWhere
        .mockResolvedValueOnce([{ id: NODE_A }])
        .mockResolvedValueOnce([{ id: EDGE_AB }]);

      const res = await updateWorkflowForUser(USER_ID, WF_ID, {
        nodes: [
          {
            id: NODE_A,
            type: "manual_trigger",
            name: "Trigger",
            position: { x: 0, y: 0 },
            data: {
              kind: "manual_trigger",
              variableName: "trigger",
              requiresFileUpload: false,
            },
          },
          {
            id: "foreign-node-id",
            type: "ai_step",
            name: "Step",
            position: { x: 100, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "step1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              requiresReview: false,
            },
          },
        ],
        edges: [
          {
            id: EDGE_AB,
            sourceNodeId: NODE_A,
            targetNodeId: "foreign-node-id",
            sourceHandle: "main",
            targetHandle: "main",
          },
        ],
      });

      expect(res).toEqual({ ok: true, value: SAMPLE_WF });
      const insertedNodes = mockInsertValues.mock.calls[0]?.[0] as Array<{
        id: string;
      }>;
      const insertedEdges = mockInsertValues.mock.calls[1]?.[0] as Array<{
        id: string;
        sourceNodeId: string;
        targetNodeId: string;
      }>;
      expect(insertedNodes[0].id).toBe(NODE_A);
      expect(insertedNodes[1].id).not.toBe("foreign-node-id");
      expect(insertedEdges[0].id).toBe(EDGE_AB);
      expect(insertedEdges[0].sourceNodeId).toBe(NODE_A);
      expect(insertedEdges[0].targetNodeId).toBe(insertedNodes[1].id);
    });

    it("validates the union of workflow and node subagentIds on create and update", async () => {
      mockWithSubagentLinkLock.mockImplementationOnce(async (_uid, cb) =>
        cb(mockDb),
      );
      mockValidateTargetSubagentIds.mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INVALID_INPUT, message: "Invalid node subagent" },
      });

      const res = await createWorkflowForUser(USER_ID, {
        name: "Node Subagent Check",
        subagentIds: [],
        nodes: [
          {
            id: NODE_A,
            type: "ai_step",
            name: "Step",
            position: { x: 0, y: 0 },
            data: {
              kind: "ai_step",
              variableName: "s1",
              prompt: "Run",
              mcpServerIds: [],
              toolIds: [],
              subagentIds: [SUB_ID],
              requiresReview: false,
            },
          },
        ],
        edges: [],
      });

      expect(res.ok).toBe(false);
      expect(mockWithSubagentLinkLock).toHaveBeenCalledTimes(1);
      expect(mockValidateTargetSubagentIds).toHaveBeenCalledWith(
        USER_ID,
        [SUB_ID],
        undefined,
        mockDb,
      );
    });

    it("enforces editor permissions and unchanged node references for non-owners", async () => {
      mockRequireAccess.mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
      });
      const denied = await updateWorkflowForUser("editor-1", WF_ID, {
        name: "Nope",
      });
      expect(denied).toEqual({
        ok: false,
        error: { code: ERROR_CODE.NOT_FOUND, message: "Not Found" },
      });

      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: USER_ID },
      });
      const badField = await updateWorkflowForUser("editor-1", WF_ID, {
        modelId: "other-model",
      });
      expect(badField.ok).toBe(false);
      if (!badField.ok) {
        expect(badField.error.code).toBe(ERROR_CODE.FORBIDDEN);
        expect(badField.error.message).toContain("modelId");
      }

      const existingNode = {
        id: NODE_A,
        type: "ai_step" as const,
        name: "Step",
        position: { x: 0, y: 0 },
        data: {
          kind: "ai_step" as const,
          variableName: "s1",
          agentId: SUB_ID,
          prompt: "Old",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      };

      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: USER_ID },
      });
      mockSelectWhere.mockResolvedValueOnce([existingNode]);
      const badRef = await updateWorkflowForUser("editor-1", WF_ID, {
        nodes: [
          {
            ...existingNode,
            data: {
              ...existingNode.data,
              agentId: "44444444-4444-4444-8444-444444444444",
            },
          },
        ],
        edges: [],
      });
      expect(badRef.ok).toBe(false);
      if (!badRef.ok) {
        expect(badRef.error.code).toBe(ERROR_CODE.FORBIDDEN);
      }

      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: USER_ID },
      });
      mockSelectWhere
        .mockResolvedValueOnce([existingNode])
        .mockResolvedValueOnce([]);
      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);
      const okEdit = await updateWorkflowForUser("editor-1", WF_ID, {
        name: "Renamed by editor",
        nodes: [
          {
            ...existingNode,
            data: { ...existingNode.data, prompt: "New prompt" },
          },
        ],
        edges: [],
      });
      expect(okEdit.ok).toBe(true);
      expect(mockSyncWorkflowSchedules).not.toHaveBeenCalled();
    });

    it("restores stored raw http_request headers and redacts webhookSecret on non-owner saves", async () => {
      const { REDACTED_HEADER_VALUE } = await import(
        "@/config/workflow-redaction"
      );
      const existingHttpNode = {
        id: NODE_A,
        type: "http_request" as const,
        name: "Secret API",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request" as const,
          variableName: "api",
          method: "POST" as const,
          url: "https://api.example.com/hook",
          headers: [{ key: "Authorization", value: "Bearer top-secret" }],
        },
      };
      const existingAiNode = {
        id: NODE_B,
        type: "ai_step" as const,
        name: "Step",
        position: { x: 200, y: 0 },
        data: {
          kind: "ai_step" as const,
          variableName: "step1",
          prompt: "Old prompt",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      };

      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: USER_ID },
      });
      mockSelectWhere
        .mockResolvedValueOnce([existingHttpNode, existingAiNode])
        .mockResolvedValueOnce([]);
      mockUpdateReturning.mockResolvedValueOnce([
        { ...SAMPLE_WF, webhookSecret: "owner-webhook-secret" },
      ]);

      const res = await updateWorkflowForUser("editor-1", WF_ID, {
        nodes: [
          {
            ...existingHttpNode,
            data: {
              ...existingHttpNode.data,
              headers: [{ key: "Authorization", value: REDACTED_HEADER_VALUE }],
            },
          },
          {
            ...existingAiNode,
            data: { ...existingAiNode.data, prompt: "Updated prompt" },
          },
        ],
        edges: [],
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.webhookSecret).toBeNull();
      }
      const insertedNodeCall = mockInsertValues.mock.calls.find(
        (call) =>
          Array.isArray(call[0]) &&
          call[0].some((n: { id?: string }) => n.id === NODE_A),
      );
      const savedHttp = (insertedNodeCall?.[0] as Array<{ id: string; data: { headers: Array<{ key: string; value: string }> } }>).find(
        (n) => n.id === NODE_A,
      );
      expect(savedHttp?.data.headers).toEqual([
        { key: "Authorization", value: "Bearer top-secret" },
      ]);
    });

    it("handles stored http_request URL credentials, empty headers, and new http_request nodes on non-owner saves", async () => {
      const { redactUrlCredentials } = await import(
        "@/lib/workflows/redact-url-credentials"
      );
      const existingCredsNode = {
        id: NODE_A,
        type: "http_request" as const,
        name: "Creds API",
        position: { x: 0, y: 0 },
        data: {
          kind: "http_request" as const,
          variableName: "credsApi",
          method: "GET" as const,
          url: "https://user:pass@api.example.com/data",
          headers: [],
        },
      };
      const newHttpNode = {
        id: NODE_B,
        type: "http_request" as const,
        name: "New API",
        position: { x: 200, y: 0 },
        data: {
          kind: "http_request" as const,
          variableName: "newApi",
          method: "GET" as const,
          url: "https://public.example.com/ok",
          headers: [],
        },
      };

      mockRequireAccess.mockResolvedValueOnce({
        ok: true,
        value: { role: "editor", ownerId: USER_ID },
      });
      mockSelectWhere
        .mockResolvedValueOnce([existingCredsNode])
        .mockResolvedValueOnce([]);
      mockUpdateReturning.mockResolvedValueOnce([SAMPLE_WF]);

      const res = await updateWorkflowForUser("editor-1", WF_ID, {
        nodes: [
          {
            ...existingCredsNode,
            data: {
              ...existingCredsNode.data,
              url: redactUrlCredentials(existingCredsNode.data.url),
              headers: [],
            },
          },
          newHttpNode,
        ],
        edges: [],
      });

      expect(res.ok).toBe(true);
    });
  });
});
