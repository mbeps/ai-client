"use client";
import { Download, Edit2, LogOut, Trash2 } from "lucide-react";
import { deleteProject } from "@/actions/projects/delete-project";
import { renameProject } from "@/actions/projects/rename-project";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { useLeaveShare } from "@/components/sharing/use-leave-share";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { can } from "@/lib/permissions/can";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Project } from "@/types/project/project";
import type { Role } from "@/types/sharing/role";

/**
 * Dropdown/Drawer menu with role-gated actions for projects.
 * Owners see Rename, Export, and Delete; editors see Rename and Leave share;
 * viewers and users see Leave share.
 *
 * @param props.project - Project entity with id, name, and optional shared access.
 */
export function ProjectOptions({ project }: { project: Project }) {
  const loadProjects = useAppStore((state) => state.loadProjects);
  const { leaveShare, isLeaving } = useLeaveShare({
    kind: "project",
    id: project.id,
    label: "project",
    onLeft: () => void loadProjects(),
  });

  const role: Role = project.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = can(role, "project", "update");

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
    id: project.id,
    type: "Project",
    onRename: (id, name) => renameProject(id, name),
    onDelete: (id) => deleteProject(id),
    redirectPath: ROUTES.PROJECTS.path,
    useRouterRefresh: true,
    onAfterMutation: loadProjects,
  });

  const items = [
    ...(canUpdate
      ? [
          {
            label: "Rename Project",
            icon: <Edit2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowRename(true),
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            label: "Export Project",
            icon: <Download className="mr-2 h-4 w-4" />,
            onClick: () =>
              void exportEntityToJson(
                {
                  sections: ["projects"],
                  filters: { projectIds: [project.id] },
                },
                "project",
                project.name,
              ),
          },
          {
            label: "Delete Project",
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
      name={project.name}
      items={items}
      isMobile={isMobile}
      showRename={showRename}
      setShowRename={setShowRename}
      showDelete={showDelete}
      setShowDelete={setShowDelete}
      isDeleting={isDeleting}
      handleRename={handleRename}
      handleDelete={handleDelete}
      renameTitle="Rename Project"
      deleteTitle="Delete Project"
      deleteDescription={`Are you sure you want to delete "${project.name}"? Associated chats will be dissociated but not deleted. This action cannot be undone.`}
    />
  );
}
