import type { ArtifactData } from "@/types/artifact/artifact-data";
import type {
  WorkflowNode,
  WorkflowNodeRunState,
} from "@/types/workflows/workflow";

/** Resolves an inline artifact for the currently selected node, or the latest shared artifact if enabled. */
export function resolveNodePreviewArtifact(
  selectedNodeId: string | null,
  nodes: WorkflowNode[],
  nodeStates: Record<string, WorkflowNodeRunState>,
  sharedCanvas = true,
): ArtifactData | null {
  const formatForNode = (
    nodeId: string,
    artifact: ArtifactData,
  ): ArtifactData => {
    const nodeName = nodes.find((n) => n.id === nodeId)?.name || "Step";
    return {
      ...artifact,
      title: artifact.title ? `${nodeName} - ${artifact.title}` : nodeName,
      messageId: `node-${nodeId}`,
    };
  };

  if (selectedNodeId) {
    const state = nodeStates[selectedNodeId];
    if (state?.artifact) {
      return formatForNode(selectedNodeId, state.artifact);
    }
  }

  if (sharedCanvas) {
    let latestNodeId: string | null = null;
    let latestCompletedAt = -Infinity;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const state = nodeStates[node.id];
      if (!state?.artifact) continue;
      const ts = state.completedAt ? Date.parse(state.completedAt) : NaN;
      if (!Number.isNaN(ts)) {
        if (ts > latestCompletedAt) {
          latestCompletedAt = ts;
          latestNodeId = node.id;
        }
      } else if (latestNodeId === null) {
        latestNodeId = node.id;
      }
    }
    if (latestNodeId && nodeStates[latestNodeId]?.artifact) {
      return formatForNode(latestNodeId, nodeStates[latestNodeId].artifact!);
    }
  }

  return null;
}
