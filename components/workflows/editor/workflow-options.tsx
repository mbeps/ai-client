"use client";

import { Download, Edit2, LogOut, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { renameWorkflow } from "@/actions/workflows/rename-workflow";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { useLeaveShare } from "@/components/sharing/use-leave-share";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { can } from "@/lib/permissions/can";
import type { WorkflowItem } from "@/types/workflows/workflow";

/**
 * Dropdown/drawer context menu for renaming, exporting, deleting, or leaving a workflow.
 */
export function WorkflowOptions({ workflow }: { workflow: WorkflowItem }) {
  const router = useRouter();
  const { leaveShare, isLeaving } = useLeaveShare({
    kind: "workflow",
    id: workflow.id,
    label: "workflow",
    onLeft: () => router.refresh(),
  });
  const {
    isMobile,
    showRename,
    setShowRename,
    showDelete,
    setShowDelete,
    isDeleting,
    handleRename,
    handleDelete,
  } = useEntityOptions({
    id: workflow.id,
    type: "Workflow",
    onRename: (id, name) => renameWorkflow(id, { name }),
    onDelete: (id) => deleteWorkflow(id),
    redirectPath: ROUTES.WORKFLOWS.AUTOMATIONS.path,
    useRouterRefresh: true,
  });

  const role = workflow.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canEdit = can(role, "workflow", "update");

  const items = [
    ...(canEdit
      ? [
          {
            label: "Rename Workflow",
            icon: <Edit2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowRename(true),
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            label: "Export Workflow",
            icon: <Download className="mr-2 h-4 w-4" />,
            onClick: () =>
              void exportEntityToJson(
                {
                  sections: ["workflows"],
                  filters: { workflowIds: [workflow.id] },
                },
                "workflow",
                workflow.name,
              ),
          },
          {
            label: "Delete Workflow",
            icon: <Trash2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowDelete(true),
            isDestructive: true,
          },
        ]
      : [
          {
            label: isLeaving ? "Leaving..." : "Leave share",
            icon: <LogOut className="mr-2 h-4 w-4" />,
            onClick: () => void leaveShare(),
            isDestructive: true,
          },
        ]),
  ];

  return (
    <BaseEntityOptions
      name={workflow.name}
      items={items}
      isMobile={isMobile}
      showRename={showRename}
      setShowRename={setShowRename}
      showDelete={showDelete}
      setShowDelete={setShowDelete}
      isDeleting={isDeleting}
      handleRename={handleRename}
      handleDelete={handleDelete}
      renameTitle="Rename Workflow"
      deleteTitle="Delete Workflow"
      deleteDescription={`Are you sure you want to delete "${workflow.name}"? This will remove all graph nodes, edges, and run history.`}
    />
  );
}
