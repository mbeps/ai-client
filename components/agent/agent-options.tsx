"use client";

import {
  Download,
  Edit2,
  Eye,
  LogOut,
  MessageSquare,
  Settings2,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteAgent } from "@/actions/agents/delete-agent";
import { renameAgent } from "@/actions/agents/rename-agent";
import { removeShare } from "@/actions/sharing/remove-share";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { ROUTES } from "@/config/routes";
import { useCreateChat } from "@/hooks/chat/use-create-chat";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { authClient } from "@/lib/auth/auth-client";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { can } from "@/lib/permissions/can";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Agent } from "@/types/agent/agent";
import type { Role } from "@/types/sharing/role";

/**
 * Dropdown/Drawer menu with role-gated actions for agents.
 * Built-in agents are read-only and omit Rename/Delete actions; `builtin:kb-reader` omits New Chat.
 *
 * @param props.agent - Unified Agent entity.
 */
export function AgentOptions({ agent }: { agent: Agent }) {
  const createNewChat = useCreateChat();
  const loadAgents = useAppStore((state) => state.loadAgents);
  const deleteAgentFromStore = useAppStore((state) => state.deleteAgent);
  const { data: session } = authClient.useSession();
  const [isLeaving, setIsLeaving] = useState(false);

  const role: Role = agent.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = !agent.isBuiltIn && can(role, "agent", "update");
  const canUse = Boolean(agent.isBuiltIn) || can(role, "agent", "use");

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
    id: agent.id,
    type: "Agent",
    onRename: (id, name) => renameAgent(id, name),
    onDelete: async (id) => {
      const res = await deleteAgent(id);
      if (res.ok) {
        deleteAgentFromStore(id);
      }
      return res;
    },
    redirectPath: ROUTES.AGENTS.path,
    useRouterRefresh: true,
    onAfterMutation: loadAgents,
  });

  const canChat = agent.id !== "builtin:kb-reader" && canUse;

  const handleLeave = async () => {
    const userId = session?.user?.id;
    if (!userId || isLeaving) return;
    setIsLeaving(true);
    try {
      const res = await removeShare({
        kind: "agent",
        id: agent.id,
        granteeId: userId,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to leave agent");
        return;
      }
      toast.success("Left shared agent");
      await loadAgents();
    } finally {
      setIsLeaving(false);
    }
  };

  const items = [
    ...(canChat
      ? [
          {
            label: "New Chat",
            icon: <MessageSquare className="mr-2 h-4 w-4" />,
            onClick: () => createNewChat("New Chat", undefined, agent.id),
          },
        ]
      : []),
    {
      label: agent.isBuiltIn || !isOwner ? "Inspect" : "Manage",
      icon:
        agent.isBuiltIn || !isOwner ? (
          <Eye className="mr-2 h-4 w-4" />
        ) : (
          <Settings2 className="mr-2 h-4 w-4" />
        ),
      href: ROUTES.AGENTS.detail(agent.id),
      separator: canChat,
    },
    ...(canUpdate
      ? [
          {
            label: "Rename Agent",
            icon: <Edit2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowRename(true),
          },
        ]
      : []),
    ...(!agent.isBuiltIn && isOwner
      ? [
          {
            label: "Export Agent",
            icon: <Download className="mr-2 h-4 w-4" />,
            onClick: () =>
              void exportEntityToJson(
                { sections: ["agents"], filters: { agentIds: [agent.id] } },
                "agent",
                agent.name,
              ),
          },
          {
            label: "Delete Agent",
            icon: <Trash2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowDelete(true),
            isDestructive: true,
          },
        ]
      : []),
    ...(!agent.isBuiltIn && !isOwner
      ? [
          {
            label: isLeaving ? "Leaving..." : "Leave share",
            icon: <LogOut className="mr-2 h-4 w-4" />,
            onClick: () => void handleLeave(),
            isDestructive: true,
          },
        ]
      : []),
  ];

  return (
    <BaseEntityOptions
      name={agent.name}
      items={items}
      isMobile={isMobile}
      showRename={showRename}
      setShowRename={setShowRename}
      showDelete={showDelete}
      setShowDelete={setShowDelete}
      isDeleting={isDeleting}
      handleRename={handleRename}
      handleDelete={handleDelete}
      renameTitle="Rename"
      deleteTitle="Delete"
    />
  );
}
