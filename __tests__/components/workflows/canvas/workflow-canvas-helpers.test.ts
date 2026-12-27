import { describe, expect, it } from "vitest";
import { findFreeNodePosition } from "@/components/workflows/canvas/workflow-canvas-helpers";
import type { WorkflowNode } from "@/types/workflows/workflow";

function makeNode(id: string, x: number, y: number): WorkflowNode {
  return {
    id,
    type: "http_request",
    name: `Node ${id}`,
    position: { x, y },
    data: {
      kind: "http_request",
      method: "GET",
      url: "https://example.com",
      headers: {},
    },
  };
}

describe("findFreeNodePosition", () => {
  it("returns rounded center when canvas has no nodes", () => {
    expect(
      findFreeNodePosition({ x: 100.4, y: 200.6 }, [], new Map()),
    ).toEqual({ x: 100, y: 201 });
  });

  it("places subsequent nodes without overlapping existing unmeasured or measured nodes (C7-01)", () => {
    const center = { x: 400, y: 300 };
    const nodes: WorkflowNode[] = [makeNode("n1", 400, 300)];
    const measured = new Map([["n1", { width: 260, height: 120 }]]);

    for (let i = 2; i <= 7; i++) {
      const next = findFreeNodePosition(center, nodes, measured);
      for (const existing of nodes) {
        const w = measured.get(existing.id)?.width ?? 260;
        const h = measured.get(existing.id)?.height ?? 120;
        const overlapsX = next.x < existing.position.x + w && next.x + 260 > existing.position.x;
        const overlapsY = next.y < existing.position.y + h && next.y + 120 > existing.position.y;
        expect(overlapsX && overlapsY).toBe(false);
      }
      nodes.push(makeNode(`n${i}`, next.x, next.y));
    }
  });
});
