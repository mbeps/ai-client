"use client";
import {
  Copy,
  Download,
  Edit2,
  FileJson,
  FileText,
  FolderOutput,
  GitFork,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { BaseEntityOptions } from "@/components/shared/base-entity-options";
import { MoveChatDialog } from "@/components/shared/move-chat-dialog";
import { ROUTES } from "@/config/routes";
import { useEntityOptions } from "@/hooks/use-entity-options";
import { getChatHref } from "@/lib/chat/get-chat-href";
import { exportChatToMarkdown } from "@/lib/data-transfer/export-chat-markdown";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Chat } from "@/types/chat/chat";

/**
 * Options menu for a chat, providing Rename, Move, and Delete actions.
 * Shares logic between the ChatCard and the global header.
 * Automatically handles navigation to the chat list after deletion.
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
  const [showMove, setShowMove] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);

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
    {
      label: "Rename",
      icon: <Edit2 className="mr-2 h-4 w-4" />,
      onClick: () => setShowRename(true),
    },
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
            label: "Duplicate Chat",
            icon: <Copy className="mr-2 h-4 w-4" />,
            onClick: () => void handleDuplicate(),
            disabled: isDuplicating,
          },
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
                    { sections: ["chats"], filters: { chatIds: [chat.id] } },
                    "chat",
                    chat.title,
                  ),
              },
              {
                label: "Markdown",
                mobileLabel: "Export as Markdown",
                icon: <FileText className="mr-2 h-4 w-4" />,
                onClick: () => void exportChatToMarkdown(chat.id, chat.title),
              },
            ],
          },
        ]),

    {
      label: "Delete Chat",
      icon: <Trash2 className="mr-2 h-4 w-4" />,
      onClick: () => setShowDelete(true),
      isDestructive: true,
      separator: true,
    },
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
      {!chat.workflowId && (
        <MoveChatDialog
          isOpen={showMove}
          onClose={() => setShowMove(false)}
          chatId={chat.id}
          currentProjectId={chat.projectId}
        />
      )}
    </>
  );
}
