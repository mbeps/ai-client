import { randomUUID } from "crypto";
import type { db } from "@/drizzle/db";
import { workflowEdge, workflowNode } from "@/drizzle/schemas/workflow-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { toAppError } from "@/lib/error/to-app-error";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import {
  extractLoopBodyMap,
  hasInvalidEdgeEndpoints,
  validateAndSortWorkflowGraph,
  WorkflowGraphError,
} from "@/lib/workflows/dag-planner";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { WorkflowEdge, WorkflowNode } from "@/types/workflows/workflow";

/**
 * Builds the default 2-node (`manual_trigger` -> `ai_step`) workflow graph
 * when no custom nodes are supplied on creation.
 */
export function buildDefaultWorkflowGraph(): {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
} {
  const triggerId = randomUUID();
  const stepId = randomUUID();
  return {
    nodes: [
      {
        id: triggerId,
        type: "manual_trigger",
        name: "Manual Trigger",
        position: { x: 80, y: 180 },
        data: {
          kind: "manual_trigger",
          variableName: "trigger",
        },
      },
      {
        id: stepId,
        type: "ai_step",
        name: "AI Step 1",
        position: { x: 400, y: 180 },
        data: {
          kind: "ai_step",
          variableName: "step1",
          prompt: "Describe what this step should do...",
          mcpServerIds: [],
          toolIds: [],
          requiresReview: false,
        },
      },
    ],
    edges: [
      {
        id: randomUUID(),
        sourceNodeId: triggerId,
        targetNodeId: stepId,
        sourceHandle: "main",
        targetHandle: "main",
      },
    ],
  };
}

/**
 * Validates workflow edge endpoints and DAG acyclicity.
 */
export function validateWorkflowGraphInput(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): Result<true, CommonError> {
  if (hasInvalidEdgeEndpoints(nodes, edges)) {
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Edge endpoints must reference nodes in this workflow",
    });
  }
  try {
    validateAndSortWorkflowGraph(nodes, edges);
    extractLoopBodyMap(nodes, edges);
  } catch (err) {
    if (err instanceof WorkflowGraphError) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: err.message,
      });
    }
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: toAppError(err).message,
    });
  }
  return ok(true);
}

/**
 * Remaps node and edge IDs to prevent global primary-key collisions across
 * workflows while preserving IDs already owned by the target workflow on update.
 * Rejects intra-graph duplicate node or edge IDs.
 */
export function remapWorkflowGraphIds(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  ownedIds?: { nodeIds: Set<string>; edgeIds: Set<string> },
): Result<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] }, CommonError> {
  const seenNodeIds = new Set<string>();
  const nodeIdMap = new Map<string, string>();
  const remappedNodes: WorkflowNode[] = [];

  for (const node of nodes) {
    if (seenNodeIds.has(node.id)) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Duplicate node IDs are not allowed in a workflow graph",
      });
    }
    seenNodeIds.add(node.id);
    const nextId = ownedIds?.nodeIds.has(node.id) ? node.id : randomUUID();
    nodeIdMap.set(node.id, nextId);
    remappedNodes.push({ ...node, id: nextId });
  }

  const seenEdgeIds = new Set<string>();
  const seenEdgeTuples = new Set<string>();
  const remappedEdges: WorkflowEdge[] = [];

  for (const edge of edges) {
    if (seenEdgeIds.has(edge.id)) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Duplicate edge IDs are not allowed in a workflow graph",
      });
    }
    seenEdgeIds.add(edge.id);
    const sourceNodeId = nodeIdMap.get(edge.sourceNodeId) ?? edge.sourceNodeId;
    const targetNodeId = nodeIdMap.get(edge.targetNodeId) ?? edge.targetNodeId;
    if (sourceNodeId === targetNodeId) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Self-loop edges are not allowed in a workflow graph",
      });
    }
    const tupleKey = `${sourceNodeId}\0${targetNodeId}\0${edge.sourceHandle}\0${edge.targetHandle}`;
    if (seenEdgeTuples.has(tupleKey)) {
      continue;
    }
    seenEdgeTuples.add(tupleKey);
    const nextId = ownedIds?.edgeIds.has(edge.id) ? edge.id : randomUUID();
    remappedEdges.push({
      ...edge,
      id: nextId,
      sourceNodeId,
      targetNodeId,
    });
  }

  return ok({ nodes: remappedNodes, edges: remappedEdges });
}

/**
 * Inserts workflow nodes and edges inside an active Drizzle transaction.
 */
export async function insertWorkflowGraph(
  tx: Pick<typeof db, "insert">,
  workflowId: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): Promise<void> {
  if (nodes.length > 0) {
    await tx.insert(workflowNode).values(
      nodes.map((node) => ({
        id: node.id,
        workflowId,
        type: node.type,
        name: node.name,
        position: node.position,
        data: node.data,
      })),
    );
  }

  if (edges.length > 0) {
    await tx.insert(workflowEdge).values(
      edges.map((edge) => ({
        id: edge.id,
        workflowId,
        sourceNodeId: edge.sourceNodeId,
        targetNodeId: edge.targetNodeId,
        sourceHandle: edge.sourceHandle,
        targetHandle: edge.targetHandle,
      })),
    );
  }
}
