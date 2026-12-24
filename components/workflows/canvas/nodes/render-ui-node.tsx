"use client";

import { LayoutTemplate } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BaseWorkflowNode } from "@/components/workflows/canvas/base-workflow-node";
import type { WorkflowCanvasNodeData } from "@/types/components/workflows/canvas/base-workflow-node";
import type { RenderUiNodeData } from "@/types/workflows/workflow";

/**
 * Custom React Flow node for deterministically rendering a saved UI template
 * using typed workflow state bindings with zero LLM calls.
 */
export function RenderUiNode({
  id,
  selected,
  data,
}: {
  id: string;
  selected?: boolean;
  data: WorkflowCanvasNodeData;
}) {
  const nodeData = data.nodeData as RenderUiNodeData;
  const bindingCount = nodeData.stateBindings.length;
  const templateLabel = nodeData.templateName.trim() || "No template";

  return (
    <BaseWorkflowNode
      id={id}
      selected={selected}
      data={data}
      icon={<LayoutTemplate className="h-4 w-4 text-cyan-500" />}
      accentClassName="border-cyan-500/30 bg-cyan-500/10"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="secondary"
          className="max-w-[160px] truncate px-1.5 py-0 font-mono text-[10px]"
        >
          {templateLabel}
        </Badge>
        {bindingCount > 0 && (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            {bindingCount} {bindingCount === 1 ? "binding" : "bindings"}
          </Badge>
        )}
        {nodeData.waitForInput && (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            Input gate
          </Badge>
        )}
      </div>
    </BaseWorkflowNode>
  );
}
