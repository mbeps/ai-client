"use client";

import { toast } from "sonner";
import { exportData } from "@/actions/data-transfer/export-data";
import { reconstructThread } from "@/lib/chat/reconstruct-thread";
import {
  downloadTextFile,
  sanitizeExportFilename,
} from "@/lib/data-transfer/download-json";
import type { ExportedChatMessage } from "@/types/schemas/data-transfer/data-transfer";

const ROLE_HEADINGS: Record<ExportedChatMessage["role"], string> = {
  user: "User",
  assistant: "Assistant",
  system: "System",
};

/** Reconstructs the active message branch from the leaf message back to the root. */
function getActiveBranch(
  messages: ExportedChatMessage[],
  currentLeafId?: string | null,
): ExportedChatMessage[] {
  if (messages.length === 0) return [];

  // Null-prototype dictionary avoids prototype lookups for arbitrary message IDs.
  const byId = Object.create(null) as Record<
    string,
    ExportedChatMessage | undefined
  >;
  for (const msg of messages) {
    byId[msg.id] = msg;
  }
  const leafId =
    currentLeafId && byId[currentLeafId]
      ? currentLeafId
      : messages[messages.length - 1].id;

  return reconstructThread(byId, leafId);
}

/** Formats a chat title and its active message branch as a Markdown document. */
function formatChatAsMarkdown(
  title: string,
  messages: ExportedChatMessage[],
  currentLeafId?: string | null,
): string {
  const sections = [`# ${title}`];
  for (const msg of getActiveBranch(messages, currentLeafId)) {
    sections.push(`## ${ROLE_HEADINGS[msg.role]}\n\n${msg.content}`);
  }
  return `${sections.join("\n\n")}\n`;
}

/**
 * Exports a single chat's active message branch as a Markdown file (without attachments)
 * using the existing `exportData` Server Action, triggers download, and shows a toast.
 *
 * @param chatId - ID of the chat to export.
 * @param label - Optional human-readable chat title used for the downloaded filename.
 * @returns `true` if the export succeeded and download was triggered, `false` otherwise.
 */
export async function exportChatToMarkdown(
  chatId: string,
  label?: string,
): Promise<boolean> {
  try {
    const res = await exportData({
      sections: ["chats"],
      filters: { chatIds: [chatId] },
    });
    if (!res.ok) {
      toast.error(res.error.message || "Failed to export chat");
      return false;
    }

    const exportedChat = res.value.chats?.[0];
    if (!exportedChat) {
      toast.error("Chat not found");
      return false;
    }

    const markdown = formatChatAsMarkdown(
      exportedChat.title,
      exportedChat.messages ?? [],
      exportedChat.currentLeafId,
    );
    const filename = sanitizeExportFilename(
      "chat",
      label ?? exportedChat.title,
      "md",
    );
    downloadTextFile(filename, markdown, "text/markdown;charset=utf-8");
    toast.success(`Exported ${filename}`);
    return true;
  } catch (error) {
    toast.error(
      error instanceof Error ? error.message : "Failed to export chat",
    );
    return false;
  }
}
