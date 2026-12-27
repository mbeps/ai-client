"use client";

import { Square } from "lucide-react";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { CanvasCard } from "@/components/chat/message/canvas-card";
import { DownloadCard } from "@/components/chat/message/download-card";
import { downloadArtifact } from "@/lib/artifacts/download-artifact";
import type { AssistantMessageBodyProps } from "@/types/components/chat/message/assistant-message-body";

/**
 * Renders the assistant message body component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function AssistantMessageBody({
  messageArtifacts,
  messageDownloads,
  content,
  isCanvasOpen,
  activeArtifactId,
  onToggleArtifact,
  createdAt,
  isStreaming = false,
  isStopped = false,
  uiSnapshots,
}: AssistantMessageBodyProps) {
  return (
    <>
      {messageArtifacts.map((art) => (
        <CanvasCard
          key={art.id}
          artifact={art}
          isOpen={Boolean(isCanvasOpen && activeArtifactId === art.id)}
          onToggle={() => onToggleArtifact?.(art)}
          onDownload={() => downloadArtifact(art)}
          createdAt={createdAt}
        />
      ))}
      {messageDownloads.map((dl) => (
        <DownloadCard
          key={dl.id}
          item={dl}
          createdAt={createdAt}
          onPreviewArtifact={
            onToggleArtifact && dl.type === "spreadsheet" && dl.attachmentId
              ? (item) =>
                  onToggleArtifact({
                    id: `att-art:${item.attachmentId}`,
                    type: "spreadsheet",
                    title: item.title,
                    content: "",
                    messageId: item.messageId,
                    attachmentId: item.attachmentId,
                  })
              : undefined
          }
        />
      ))}
      <MarkdownRenderer
        content={content}
        isStreaming={isStreaming}
        uiSnapshots={uiSnapshots}
      />
      {isStopped && !isStreaming && (
        <div
          role="status"
          className="text-muted-foreground mt-2 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs"
        >
          <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          <span>Response cancelled</span>
        </div>
      )}
    </>
  );
}
