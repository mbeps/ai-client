"use client";
import {
  Copy,
  Download,
  Edit2,
  FileJson,
  FileText,
  FolderOutput,
  GitFork,
  LogOut,
  Share2,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { removeShare } from "@/actions/sharing/remove-share";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { MoveChatDialog } from "@/components/shared/move-chat-dialog";
import { ShareChatDialog } from "@/components/sharing/share-chat-dialog";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { authClient } from "@/lib/auth/auth-client";
import { getChatHref } from "@/lib/chat/get-chat-href";
import { exportChatToMarkdown } from "@/lib/data-transfer/export-chat-markdown";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { can } from "@/lib/permissions/can";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Options menu for a chat, role-gated by `chat.access?.role ?? "owner"`.
 * Owners see Share, Rename, Move, Export, and Delete; non-owners see
 * role-permitted actions plus Duplicate to my chats and Leave share.
 *
 * @param props.chat - The chat entity to manage.
 */
export function ChatOptions({
  chat,
  trigger,
  redirectPath = ROUTES.CHATS.path,
  onViewForks,
}: {
  chat: Chat;
  trigger?: React.ReactNode;
  redirectPath?: string;
  onViewForks?: () => void;
}) {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const [showMove, setShowMove] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const role = chat.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = can(role, "chat", "update");
  const canDelete = can(role, "chat", "delete");
  const canShare = can(role, "chat", "share");

  const renameChatDb = useAppStore((state) => state.renameChatDb);
  const deleteChatDb = useAppStore((state) => state.deleteChatDb);
  const duplicateChatDb = useAppStore((state) => state.duplicateChatDb);

  const handleDuplicate = async () => {
    if (isDuplicating) return;
    setIsDuplicating(true);
    try {
      const res = await duplicateChatDb(chat.id);
      if (res.ok) {
        toast.success("Chat duplicated");
        router.push(getChatHref(res.value));
      } else {
        toast.error(res.error.message || "Failed to duplicate chat");
      }
    } finally {
      setIsDuplicating(false);
    }
  };

  const handleLeaveShare = async () => {
    const userId = session?.user?.id;
    if (!userId || isLeaving) return;
    setIsLeaving(true);
    try {
      const res = await removeShare({
        kind: "chat",
        id: chat.id,
        granteeId: userId,
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to leave chat");
        return;
      }
      toast.success("Left shared chat");
      router.push(redirectPath);
      router.refresh();
    } finally {
      setIsLeaving(false);
    }
  };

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
    id: chat.id,
    type: "Chat",
    onRename: (id, name) => renameChatDb(id, name),
    onDelete: (id) => deleteChatDb(id),
    redirectPath,
    useRouterRefresh: true,
  });

  const items = [
    ...(canShare && !chat.workflowId
      ? [
          {
            label: "Share",
            icon: <Share2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowShare(true),
          },
        ]
      : []),
    ...(canUpdate
      ? [
          {
            label: "Rename",
            icon: <Edit2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowRename(true),
          },
        ]
      : []),
    ...(chat.workflowId
      ? []
      : [
          ...(onViewForks && chat.forkGroupId
            ? [
                {
                  label: "View Forks",
                  icon: <GitFork className="mr-2 h-4 w-4" />,
                  onClick: onViewForks,
                },
              ]
            : []),
          {
            label: isOwner ? "Duplicate Chat" : "Duplicate to my chats",
            icon: <Copy className="mr-2 h-4 w-4" />,
            onClick: () => void handleDuplicate(),
            disabled: isDuplicating,
          },
          ...(isOwner
            ? [
                {
                  label: "Move Chat",
                  icon: <FolderOutput className="mr-2 h-4 w-4" />,
                  onClick: () => setShowMove(true),
                },
                {
                  label: "Export Chat",
                  icon: <Download className="mr-2 h-4 w-4" />,
                  subItems: [
                    {
                      label: "JSON",
                      mobileLabel: "Export as JSON",
                      icon: <FileJson className="mr-2 h-4 w-4" />,
                      onClick: () =>
                        void exportEntityToJson(
                          {
                            sections: ["chats"],
                            filters: { chatIds: [chat.id] },
                          },
                          "chat",
                          chat.title,
                        ),
                    },
                    {
                      label: "Markdown",
                      mobileLabel: "Export as Markdown",
                      icon: <FileText className="mr-2 h-4 w-4" />,
                      onClick: () =>
                        void exportChatToMarkdown(chat.id, chat.title),
                    },
                  ],
                },
              ]
            : []),
        ]),
    ...(!isOwner
      ? [
          {
            label: "Leave share",
            icon: <LogOut className="mr-2 h-4 w-4" />,
            onClick: () => void handleLeaveShare(),
            disabled: isLeaving,
            isDestructive: true,
            separator: true,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            label: "Delete Chat",
            icon: <Trash2 className="mr-2 h-4 w-4" />,
            onClick: () => setShowDelete(true),
            isDestructive: true,
            separator: true,
          },
        ]
      : []),
  ];

  return (
    <>
      <BaseEntityOptions
        name={chat.title}
        items={items}
        isMobile={isMobile}
        menuContentClassName="min-w-64"
        showRename={showRename}
        setShowRename={setShowRename}
        showDelete={showDelete}
        setShowDelete={setShowDelete}
        isDeleting={isDeleting}
        handleRename={handleRename}
        handleDelete={handleDelete}
        renameTitle="Rename Chat"
        renameLabel="Title"
        deleteTitle="Delete Chat"
        trigger={trigger}
      />
      {!chat.workflowId && isOwner && (
        <>
          <MoveChatDialog
            isOpen={showMove}
            onClose={() => setShowMove(false)}
            chatId={chat.id}
            currentProjectId={chat.projectId}
          />
          <ShareChatDialog
            chatId={chat.id}
            chatTitle={chat.title}
            open={showShare}
            onOpenChange={setShowShare}
          />
        </>
      )}
    </>
  );
}
