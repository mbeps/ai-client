import type { Edge } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { mapConnectedEdges, toReactFlowEdges } from "@/components/workflows/canvas/workflow-canvas-helpers";

describe("mapConnectedEdges", () => {
  it("assigns a fresh UUID to newly connected edges while preserving existing edge IDs", () => {
    const existingEdge: Edge = {
      id: "11111111-1111-4111-8111-111111111111",
      source: "n1",
      target: "n2",
      sourceHandle: "main",
      targetHandle: "main",
    };

    const result = mapConnectedEdges(
      {
        source: "n2",
        target: "n3",
        sourceHandle: "true",
        targetHandle: "main",
      },
      [existingEdge],
    );

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(existingEdge.id);
    expect(result[1].id).not.toContain("reactflow__edge");
    expect(result[1].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(result[1].sourceNodeId).toBe("n2");
    expect(result[1].targetNodeId).toBe("n3");
    expect(result[1].sourceHandle).toBe("true");
  });
});

it("labels branch edges, leaves missing handles unlabeled, and animates active sources", () => {
  const flow = toReactFlowEdges({
    edges: [
      { id: "labelled", sourceNodeId: "branch", sourceHandle: "true", targetNodeId: "finish" },
      { id: "ordinary", sourceNodeId: "other", targetNodeId: "finish" },
    ],
    selectedEdgeIds: new Set(["labelled"]),
    nodeStates: { branch: { status: "running" } },
  });
  expect(flow[0]).toMatchObject({ label: "true", selected: true, animated: true });
  expect(flow[1]).toMatchObject({ label: undefined, selected: false, animated: false });
});
