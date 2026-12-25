"use client";

import { Edit2, LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { removeShare } from "@/actions/sharing/remove-share";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { authClient } from "@/lib/auth/auth-client";
import { can } from "@/lib/permissions/can";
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
  const { data: session } = authClient.useSession();
  const [isLeaving, setIsLeaving] = useState(false);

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
    onDelete: (id) => deleteKnowledgebase(id),
    redirectPath: ROUTES.KNOWLEDGEBASES.path,
    useRouterRefresh: true,
    onAfterMutation,
  });

  const handleLeave = async () => {
    const userId = session?.user?.id;
    if (!userId || isLeaving) return;
    setIsLeaving(true);
    try {
      const res = await removeShare({
        kind: "knowledgebase",
        id: kb.id,
        granteeId: userId,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to leave knowledge base");
        return;
      }
      toast.success("Left shared knowledge base");
      onAfterMutation?.();
    } finally {
      setIsLeaving(false);
    }
  };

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
            onClick: () => void handleLeave(),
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
