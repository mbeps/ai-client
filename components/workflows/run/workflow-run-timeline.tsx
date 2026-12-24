"use client";

import { WorkflowRunNodeCard } from "@/components/workflows/run/workflow-run-node-card";
import type { WorkflowRunTimelineProps } from "@/types/components/workflows/run/workflow-run-timeline";

/**
 * Scrollable chronological node execution trace for a workflow run.
 */
export function WorkflowRunTimeline({
  nodes,
  nodeStates,
  selectedNodeId,
  onSelectNode,
}: WorkflowRunTimelineProps) {
  return (
    <div className="space-y-3 p-4">
      {nodes.map((node) => (
        <WorkflowRunNodeCard
          key={node.id}
          node={node}
          state={nodeStates[node.id]}
          isSelected={selectedNodeId === node.id}
          onClick={() => onSelectNode(node.id)}
        />
      ))}
    </div>
  );
}
