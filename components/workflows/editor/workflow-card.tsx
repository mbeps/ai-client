"use client";

import { Eye, PlayCircle, Settings2, Workflow } from "lucide-react";
import Link from "next/link";
import { EntityCard } from "@/components/shared/entity-card";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { WorkflowOptions } from "@/components/workflows/editor/workflow-options";
import { ROUTES } from "@/config/routes";
import { can } from "@/lib/permissions/can";
import type { WorkflowCardProps } from "@/types/components/workflows/editor/workflow-card";

/**
 * Displays a visual DAG workflow item in the workflows list page.
 */
export function WorkflowCard({ workflow }: WorkflowCardProps) {
  const count = workflow.nodeCount ?? 0;
  const role = workflow.access?.role ?? "owner";
  const canEdit = can(role, "workflow", "update");
  const canRun = can(role, "workflow", "use");

  return (
    <EntityCard
      horizontal
      icon={<Workflow className="text-primary h-4 w-4" />}
      title={
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-base font-semibold">{workflow.name}</h3>
          <Badge
            variant="secondary"
            className="h-5 px-1.5 text-[10px] font-medium"
          >
            {count} {count === 1 ? "node" : "nodes"}
          </Badge>
          <SharedByBadge access={workflow.access} />
        </div>
      }
      description={workflow.description}
      rightActions={
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8" asChild>
                <Link
                  href={ROUTES.WORKFLOWS.AUTOMATIONS.detail(workflow.id)}
                  aria-label={canEdit ? "Edit Workflow" : "View Workflow"}
                >
                  {canEdit ? (
                    <Settings2 className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {canEdit ? "Edit Workflow" : "View Workflow"}
            </TooltipContent>
          </Tooltip>

          {canRun && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" className="h-8 w-8" asChild>
                  <Link
                    href={`${ROUTES.WORKFLOWS.AUTOMATIONS.detail(workflow.id)}?tab=runs`}
                    aria-label="View Runs"
                  >
                    <PlayCircle className="h-4 w-4" />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>View Runs</TooltipContent>
            </Tooltip>
          )}
        </div>
      }
      menu={<WorkflowOptions workflow={workflow} />}
    />
  );
}
