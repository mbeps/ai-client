"use client";

import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BaseWorkflowNode } from "@/components/workflows/canvas/base-workflow-node";
import { describeSchedule } from "@/lib/workflows/schedule-cron";
import type { WorkflowCanvasNodeData } from "@/types/components/workflows/canvas/base-workflow-node";
import type { ScheduleTriggerNodeData } from "@/types/workflows/workflow";

/**
 * Custom React Flow node for recurring cron-based Schedule Triggers.
 */
export function ScheduleTriggerNode({
  id,
  selected,
  data,
}: {
  id: string;
  selected?: boolean;
  data: WorkflowCanvasNodeData;
}) {
  const nodeData = data.nodeData as
    | Partial<ScheduleTriggerNodeData>
    | undefined;
  const enabled = nodeData?.enabled !== false;
  const summary = enabled
    ? describeSchedule(nodeData?.cronExpression ?? "0 9 * * *")
    : "Paused";
  const timezone = nodeData?.timezone ?? "UTC";

  return (
    <BaseWorkflowNode
      id={id}
      selected={selected}
      data={data}
      icon={<Clock className="h-4 w-4 text-amber-500" />}
      accentClassName="border-amber-500/30 bg-amber-500/10"
      hasTargetHandle={false}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant={enabled ? "secondary" : "outline"}
          className="max-w-[160px] truncate px-1.5 py-0 text-[10px]"
          title={summary}
        >
          {summary}
        </Badge>
        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
          {timezone}
        </Badge>
      </div>
    </BaseWorkflowNode>
  );
}
