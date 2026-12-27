import { addEdge, type Connection, type Edge, type Node } from "@xyflow/react";
import type { Agent } from "@/types/agent/agent";
import type { WorkflowCanvasNodeData } from "@/types/components/workflows/canvas/base-workflow-node";
import type { WorkflowVisualNodeStatus } from "@/types/components/workflows/canvas/node-status-indicator";
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

const HANDLE_LABELS = new Set(["true", "false", "body", "done"]);
const DEFAULT_NODE_WIDTH = 260;
const DEFAULT_NODE_HEIGHT = 120;
const NODE_SPACING = 32;

/**
 * Returns whether two axis-aligned rectangles overlap with a minimum spacing buffer.
 */
function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    a.x < b.x + b.width + NODE_SPACING &&
    a.x + a.width + NODE_SPACING > b.x &&
    a.y < b.y + b.height + NODE_SPACING &&
    a.y + a.height + NODE_SPACING > b.y
  );
}

/**
 * Finds a deterministic free flow-coordinate position near `center` that does not
 * overlap any existing node rectangle.
 */
export function findFreeNodePosition(
  center: { x: number; y: number },
  nodes: readonly WorkflowNode[],
  measuredMap: ReadonlyMap<string, { width?: number; height?: number }>,
): { x: number; y: number } {
  const occupied = nodes.map((node) => {
    const measured = measuredMap.get(node.id);
    return {
      x: node.position.x,
      y: node.position.y,
      width: measured?.width ?? DEFAULT_NODE_WIDTH,
      height: measured?.height ?? DEFAULT_NODE_HEIGHT,
    };
  });

  const baseX = Math.round(center.x);
  const baseY = Math.round(center.y);
  const stepX = DEFAULT_NODE_WIDTH + NODE_SPACING;
  const stepY = DEFAULT_NODE_HEIGHT + NODE_SPACING;

  for (let row = 0; row < 20; row++) {
    for (let col = 0; col <= row; col++) {
      const candidate = {
        x: baseX + col * stepX,
        y: baseY + row * stepY,
        width: DEFAULT_NODE_WIDTH,
        height: DEFAULT_NODE_HEIGHT,
      };
      if (!occupied.some((rect) => rectsOverlap(candidate, rect))) {
        return { x: candidate.x, y: candidate.y };
      }
      if (col < row) {
        const alt = {
          x: baseX + row * stepX,
          y: baseY + col * stepY,
          width: DEFAULT_NODE_WIDTH,
          height: DEFAULT_NODE_HEIGHT,
        };
        if (!occupied.some((rect) => rectsOverlap(alt, rect))) {
          return { x: alt.x, y: alt.y };
        }
      }
    }
  }

  return { x: baseX, y: baseY + occupied.length * stepY };
}

/**
 * Maps a persisted workflow node run state to the visual status shown on the canvas.
 */
function mapRunStatus(state?: WorkflowNodeRunState): WorkflowVisualNodeStatus {
  return state ? state.status : "pending";
}

/** Map domain workflow nodes into React Flow node objects. */
export function toReactFlowNodes(params: {
  nodes: WorkflowNode[];
  measuredMap: Map<string, { width?: number; height?: number }>;
  agentById: Map<string, Agent>;
  selectedNodeId: string | null;
  nodeStates?: Record<string, WorkflowNodeRunState>;
  requiresFileUpload?: boolean;
  readOnly: boolean;
  onConfigure?: (id: string) => void;
  onDelete?: (id: string) => void;
}): Node<WorkflowCanvasNodeData>[] {
  const {
    nodes,
    measuredMap,
    agentById,
    selectedNodeId,
    nodeStates,
    requiresFileUpload,
    readOnly,
    onConfigure,
    onDelete,
  } = params;

  return nodes.map((node) => {
    const measured = measuredMap.get(node.id);
    const agentId =
      node.data.kind === "ai_step" ? node.data.agentId : undefined;
    const matchedAgent = agentId ? agentById.get(agentId) : undefined;
    return {
      id: node.id,
      type: node.type,
      position: node.position,
      ...(measured ? { measured } : {}),
      selected: node.id === selectedNodeId,
      data: {
        label: node.name,
        nodeData: node.data,
        status: mapRunStatus(nodeStates?.[node.id]),
        ...(node.data.kind === "manual_trigger"
          ? { requiresFileUpload: Boolean(requiresFileUpload) }
          : {}),
        ...(agentId
          ? {
              linkedAgent: matchedAgent
                ? { id: matchedAgent.id, name: matchedAgent.name }
                : null,
              missingAgent: !matchedAgent,
            }
          : {}),
        readOnly,
        onConfigure: readOnly ? undefined : onConfigure,
        onDelete: readOnly ? undefined : onDelete,
      },
    };
  });
}

/** Map domain workflow edges into React Flow edge objects. */
export function toReactFlowEdges(params: {
  edges: WorkflowEdge[];
  nodeStates?: Record<string, WorkflowNodeRunState>;
  selectedEdgeIds: Set<string>;
}): Edge[] {
  const { edges, nodeStates, selectedEdgeIds } = params;
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    selected: selectedEdgeIds.has(edge.id),
    label: HANDLE_LABELS.has(edge.sourceHandle ?? "")
      ? edge.sourceHandle
      : undefined,
    animated: nodeStates?.[edge.sourceNodeId]?.status === "running",
  }));
}

/**
 * Reconcile updated React Flow nodes back into domain nodes.
 * Returns `null` when neither node membership nor positions changed.
 */
export function applyReactFlowNodesChanges(
  nodes: WorkflowNode[],
  updated: Node<WorkflowCanvasNodeData>[],
): WorkflowNode[] | null {
  const updatedMap = new Map(updated.map((n) => [n.id, n]));
  const hasRemoved = updated.length !== nodes.length;
  const hasPositionChange = nodes.some((n) => {
    const next = updatedMap.get(n.id);
    return (
      next &&
      (next.position.x !== n.position.x || next.position.y !== n.position.y)
    );
  });
  if (!hasRemoved && !hasPositionChange) return null;

  return nodes
    .filter((n) => updatedMap.has(n.id))
    .map((n) => ({
      ...n,
      position: updatedMap.get(n.id)?.position ?? n.position,
    }));
}

/** Connect a new React Flow edge and map the full edge list back to domain edges. */
export function mapConnectedEdges(
  connection: Connection,
  rfEdges: Edge[],
): WorkflowEdge[] {
  const existingIds = new Set(rfEdges.map((edge) => edge.id));
  return addEdge(connection, rfEdges).map((edge) => ({
    id: existingIds.has(edge.id) ? edge.id : crypto.randomUUID(),
    sourceNodeId: edge.source,
    targetNodeId: edge.target,
    sourceHandle: edge.sourceHandle ?? "main",
    targetHandle: edge.targetHandle ?? "main",
  }));
}
