"use client";

import { Edit2, LogOut, Trash2 } from "lucide-react";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { useLeaveShare } from "@/components/sharing/use-leave-share";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { can } from "@/lib/permissions/can";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { Role } from "@/types/sharing/role";

/**
 * Dropdown/Drawer menu with role-gated actions for knowledgebases.
 * Owners see Rename and Delete; editors see Rename and Leave share;
 * viewers and users see Leave share.
 *
 * @param props.kb - Knowledgebase entity with id, name, and optional shared access.
 */
export function KnowledgebaseOptions({
  kb,
  onAfterMutation,
}: {
  kb: Knowledgebase;
  onAfterMutation?: () => void;
}) {
  const { leaveShare, isLeaving } = useLeaveShare({
    kind: "knowledgebase",
    id: kb.id,
    label: "knowledge base",
    onLeft: onAfterMutation,
  });

  const role: Role = kb.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = can(role, "knowledgebase", "update");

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
    id: kb.id,
    type: "Knowledgebase",
    onRename: (id, newName) => updateKnowledgebase(id, { name: newName }),
    onDelete: async (id) => {
      const res = await deleteKnowledgebase(id);
      if (res.ok) {
        void useAppStore.getState().loadKnowledgebases();
      }
      return res;
    },
    redirectPath: ROUTES.KNOWLEDGEBASES.path,
    useRouterRefresh: true,
    onAfterMutation,
  });

  const items = [
    ...(canUpdate
      ? [
          {
            label: "Rename",
            icon: <Edit2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowRename(true),
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            label: "Delete",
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
      name={kb.name}
      items={items}
      isMobile={isMobile}
      showRename={showRename}
      setShowRename={setShowRename}
      showDelete={showDelete}
      setShowDelete={setShowDelete}
      isDeleting={isDeleting}
      handleRename={handleRename}
      handleDelete={handleDelete}
      renameTitle="Rename Knowledgebase"
      deleteTitle="Delete Knowledgebase"
      deleteDescription={`Are you sure you want to delete "${kb.name}"? This cannot be undone.`}
    />
  );
}
