"use client";

import {
  BrainCircuit,
  Database,
  FileText,
  History,
  LayoutPanelLeft,
  Network,
  Settings,
  Shield,
  Users,
  Workflow,
  Wrench,
} from "lucide-react";
import { SidebarTabsList } from "@/components/shared/sidebar-tabs";
import { Badge } from "@/components/ui/badge";
import { can } from "@/lib/permissions/can";
import type { WorkflowEditorTabsListProps } from "@/types/components/workflows/editor/workflow-editor-tabs-list";

/**
 * Vertical sidebar tab trigger rail for the DAG workflow studio.
 */
export function WorkflowEditorTabsList({
  isNew,
  nodeCount,
  runCount,
  access,
}: WorkflowEditorTabsListProps) {
  const role = access?.role ?? "owner";
  const isOwner = role === "owner";
  const canRun = can(role, "workflow", "use");

  return (
    <SidebarTabsList
      className="max-h-full overflow-y-auto max-lg:justify-start"
      items={[
        {
          value: "canvas",
          label: "Workflow Canvas",
          icon: <Workflow className="mr-2 h-4 w-4" />,
          adornment:
            nodeCount > 0 ? (
              <Badge
                variant="secondary"
                className="ml-auto px-1.5 py-0 font-mono text-[10px]"
              >
                {nodeCount}
              </Badge>
            ) : null,
        },
        {
          value: "context",
          label: "Global Context",
          icon: <FileText className="mr-2 h-4 w-4" />,
        },
        ...(isOwner
          ? [
              {
                value: "knowledge",
                label: "Knowledge Bases",
                icon: <Database className="mr-2 h-4 w-4" />,
              },
              {
                value: "tools",
                label: "Tools",
                icon: <Wrench className="mr-2 h-4 w-4" />,
              },
              {
                value: "canvas-config",
                label: "Canvas",
                icon: <LayoutPanelLeft className="mr-2 h-4 w-4" />,
              },
              {
                value: "skills",
                label: "Skills",
                icon: <BrainCircuit className="mr-2 h-4 w-4" />,
              },
              {
                value: "subagents",
                label: "Subagents",
                icon: <Network className="mr-2 h-4 w-4" />,
              },
            ]
          : []),
        ...(!isNew && canRun
          ? [
              {
                value: "runs",
                label: "Runs",
                icon: <History className="mr-2 h-4 w-4" />,
                adornment:
                  runCount > 0 ? (
                    <Badge
                      variant="secondary"
                      className="ml-auto px-1.5 py-0 font-mono text-[10px]"
                    >
                      {runCount}
                    </Badge>
                  ) : null,
              },
            ]
          : []),
        {
          value: "settings",
          label: "Settings",
          icon: <Settings className="mr-2 h-4 w-4" />,
        },
        ...(!isNew && isOwner
          ? [
              {
                value: "sharing",
                label: "Sharing",
                icon: <Users className="mr-2 h-4 w-4" />,
              },
              {
                value: "danger",
                label: "Danger Zone",
                icon: <Shield className="mr-2 h-4 w-4" />,
              },
            ]
          : []),
      ]}
    />
  );
}
