"use client";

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
    </>
  );
}
