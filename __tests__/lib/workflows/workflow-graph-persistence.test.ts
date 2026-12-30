import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import {
  buildDefaultWorkflowGraph,
  insertWorkflowGraph,
  remapWorkflowGraphIds,
  validateWorkflowGraphInput,
} from "@/lib/workflows/workflow-graph-persistence";
import type { WorkflowEdge, WorkflowNode } from "@/types/workflows/workflow";

function makeNode(id: string, type: WorkflowNode["type"] = "ai_step"): WorkflowNode {
  if (type === "manual_trigger") {
    return {
      id,
      type: "manual_trigger",
      name: `Trigger ${id}`,
      position: { x: 0, y: 0 },
      data: {
        kind: "manual_trigger",
        variableName: "trigger",
        requiresFileUpload: false,
      },
    };
  }
  return {
    id,
    type: "ai_step",
    name: `Step ${id}`,
    position: { x: 200, y: 0 },
    data: {
      kind: "ai_step",
      variableName: `step_${id}`,
      prompt: "Do something",
      mcpServerIds: [],
      toolIds: [],
      requiresReview: false,
    },
  };
}

function makeEdge(
  id: string,
  sourceNodeId: string,
  targetNodeId: string,
  sourceHandle = "main",
  targetHandle = "main",
): WorkflowEdge {
  return {
    id,
    sourceNodeId,
    targetNodeId,
    sourceHandle,
    targetHandle,
  };
}

describe("workflow-graph-persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("buildDefaultWorkflowGraph", () => {
    it("creates a 2-node manual_trigger -> ai_step graph with valid UUIDs", () => {
      const graph = buildDefaultWorkflowGraph();
      expect(graph.nodes).toHaveLength(2);
      expect(graph.edges).toHaveLength(1);
      expect(graph.nodes[0].type).toBe("manual_trigger");
      expect(graph.nodes[1].type).toBe("ai_step");
      expect(graph.edges[0].sourceNodeId).toBe(graph.nodes[0].id);
      expect(graph.edges[0].targetNodeId).toBe(graph.nodes[1].id);
    });
  });

  describe("validateWorkflowGraphInput", () => {
    it("returns ok(true) for a valid DAG", () => {
      const n1 = makeNode("n1", "manual_trigger");
      const n2 = makeNode("n2");
      const res = validateWorkflowGraphInput([n1, n2], [makeEdge("e1", "n1", "n2")]);
      expect(res).toEqual({ ok: true, value: true });
    });

    it("fails when an edge references an unknown node ID", () => {
      const n1 = makeNode("n1", "manual_trigger");
      const res = validateWorkflowGraphInput([n1], [makeEdge("e1", "n1", "missing")]);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("fails when the graph contains a cycle", () => {
      const n1 = makeNode("n1");
      const n2 = makeNode("n2");
      const res = validateWorkflowGraphInput(
        [n1, n2],
        [makeEdge("e1", "n1", "n2"), makeEdge("e2", "n2", "n1")],
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
        expect(res.error.message).toContain("cycle");
      }
    });

    it("surfaces actionable WorkflowGraphError message for invalid loop wiring", () => {
      const trigger = makeNode("t1", "manual_trigger");
      const loop: WorkflowNode = {
        id: "l1",
        type: "loop",
        name: "Loop",
        position: { x: 100, y: 0 },
        data: {
          kind: "loop",
          variableName: "loop1",
          mode: "count",
          count: 2,
          maxIterations: 20,
        },
      };
      const nested: WorkflowNode = {
        ...loop,
        id: "l2",
        name: "Nested Loop",
        data: { ...loop.data, variableName: "loop2" },
      };
      const res = validateWorkflowGraphInput(
        [trigger, loop, nested],
        [
          makeEdge("e1", "t1", "l1"),
          makeEdge("e2", "l1", "l2", "body", "main"),
        ],
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
        expect(res.error.message).toMatch(/nested loop/i);
      }
    });

    it("masks unexpected non-WorkflowGraphError exceptions via toAppError", async () => {
      const dagPlanner = await import("@/lib/workflows/dag-planner");
      const spy = vi
        .spyOn(dagPlanner, "validateAndSortWorkflowGraph")
        .mockImplementationOnce(() => {
          throw new Error("unexpected boom");
        });
      const res = validateWorkflowGraphInput([makeNode("n1")], []);
      spy.mockRestore();
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
        expect(res.error.message).toContain("Something went wrong");
      }
    });
  });

  describe("remapWorkflowGraphIds", () => {
    it("generates fresh UUIDs for unowned nodes and edges and remaps edge endpoints", () => {
      const n1 = makeNode("n1", "manual_trigger");
      const n2 = makeNode("n2");
      const e1 = makeEdge("e1", "n1", "n2");

      const res = remapWorkflowGraphIds([n1, n2], [e1]);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.nodes[0].id).not.toBe("n1");
        expect(res.value.nodes[1].id).not.toBe("n2");
        expect(res.value.edges[0].id).not.toBe("e1");
        expect(res.value.edges[0].sourceNodeId).toBe(res.value.nodes[0].id);
        expect(res.value.edges[0].targetNodeId).toBe(res.value.nodes[1].id);
      }
    });

    it("preserves IDs owned by the target workflow and falls back for external endpoints", () => {
      const n1 = makeNode("owned-n1", "manual_trigger");
      const e1 = makeEdge("owned-e1", "owned-n1", "external-n2");
      const e2 = makeEdge("owned-e2", "external-n1", "owned-n1");

      const res = remapWorkflowGraphIds([n1], [e1, e2], {
        nodeIds: new Set(["owned-n1"]),
        edgeIds: new Set(["owned-e1", "owned-e2"]),
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.nodes[0].id).toBe("owned-n1");
        expect(res.value.edges[0].id).toBe("owned-e1");
        expect(res.value.edges[0].sourceNodeId).toBe("owned-n1");
        expect(res.value.edges[0].targetNodeId).toBe("external-n2");
        expect(res.value.edges[1].sourceNodeId).toBe("external-n1");
        expect(res.value.edges[1].targetNodeId).toBe("owned-n1");
      }
    });

    it("rejects duplicate node IDs", () => {
      const res = remapWorkflowGraphIds([makeNode("dup"), makeNode("dup")], []);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("rejects duplicate edge IDs", () => {
      const n1 = makeNode("n1");
      const n2 = makeNode("n2");
      const res = remapWorkflowGraphIds(
        [n1, n2],
        [makeEdge("dup-e", "n1", "n2"), makeEdge("dup-e", "n1", "n2", "alt", "main")],
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("rejects self-loop edges (sourceNodeId === targetNodeId)", () => {
      const n1 = makeNode("n1");
      const res = remapWorkflowGraphIds([n1], [makeEdge("e1", "n1", "n1")]);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      }
    });

    it("deduplicates duplicate (sourceNodeId, targetNodeId, sourceHandle, targetHandle) tuples while keeping distinct handles", () => {
      const n1 = makeNode("n1");
      const n2 = makeNode("n2");
      const e1 = makeEdge("e1", "n1", "n2", "main", "main");
      const e2Dup = makeEdge("e2", "n1", "n2", "main", "main");
      const e3DistinctHandle = makeEdge("e3", "n1", "n2", "true", "main");

      const res = remapWorkflowGraphIds([n1, n2], [e1, e2Dup, e3DistinctHandle]);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.edges).toHaveLength(2);
        expect(res.value.edges[0].sourceHandle).toBe("main");
        expect(res.value.edges[1].sourceHandle).toBe("true");
      }
    });
  });

  describe("insertWorkflowGraph", () => {
    it("skips inserts when nodes and edges are empty", async () => {
      const mockInsert = vi.fn();
      await insertWorkflowGraph({ insert: mockInsert } as never, "wf-1", [], []);
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it("inserts nodes and edges with workflowId", async () => {
      const mockValues = vi.fn().mockResolvedValue(undefined);
      const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
      const n1 = makeNode("n1", "manual_trigger");
      const n2 = makeNode("n2");
      const e1 = makeEdge("e1", "n1", "n2");

      await insertWorkflowGraph({ insert: mockInsert } as never, "wf-1", [n1, n2], [e1]);
      expect(mockInsert).toHaveBeenCalledTimes(2);
      expect(mockValues).toHaveBeenNthCalledWith(
        1,
        expect.arrayContaining([
          expect.objectContaining({ id: "n1", workflowId: "wf-1" }),
          expect.objectContaining({ id: "n2", workflowId: "wf-1" }),
        ]),
      );
      expect(mockValues).toHaveBeenNthCalledWith(
        2,
        expect.arrayContaining([
          expect.objectContaining({ id: "e1", workflowId: "wf-1", sourceNodeId: "n1", targetNodeId: "n2" }),
        ]),
      );
    });
  });
});
