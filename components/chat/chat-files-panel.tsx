"use client";

import {
  Archive,
  Download,
  FileAudio,
  FileCode,
  FileDown,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  HardDrive,
  Loader2,
  Paperclip,
  Trash2,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/utils/download-file";
import {
  formatFileSize,
  formatStorageTotal,
} from "@/lib/utils/format-file-size";
import type { ChatFilesPanelProps } from "@/types/components/chat/chat-files-panel";
import type { DownloadItemType } from "@/types/download/download-item";
import type {
  ChatFileGroup,
  ChatFileItem,
  ChatFilesSummary,
} from "@/types/lib/chat/collect-chat-files";

const SEGMENT_COLORS: Record<DownloadItemType, string> = {
  image: "bg-sky-500",
  document: "bg-primary",
  spreadsheet: "bg-emerald-500",
  code: "bg-violet-500",
  audio: "bg-pink-500",
  video: "bg-orange-500",
  archive: "bg-amber-500",
  file: "bg-muted-foreground",
};

/**
 * Renders the appropriate icon for a downloadable chat file category.
 */
function renderFileTypeIcon(type: DownloadItemType, className = "size-4") {
  switch (type) {
    case "image":
      return <FileImage className={`${className} text-sky-500`} />;
    case "document":
      return <FileText className={`${className} text-primary`} />;
    case "spreadsheet":
      return <FileSpreadsheet className={`${className} text-emerald-500`} />;
    case "code":
      return <FileCode className={`${className} text-violet-500`} />;
    case "audio":
      return <FileAudio className={`${className} text-pink-500`} />;
    case "video":
      return <FileVideo className={`${className} text-orange-500`} />;
    case "archive":
      return <Archive className={`${className} text-amber-500`} />;
    default:
      return <FileDown className={`${className} text-muted-foreground`} />;
  }
}

/**
 * Builds a concise human-readable breakdown string from chat file summary counts.
 */
function buildBreakdownText(summary: ChatFilesSummary): string {
  const parts: string[] = [];
  if (summary.userCount > 0) {
    parts.push(
      `${summary.userCount} user (${formatStorageTotal(summary.userBytes)})`,
    );
  }
  if (summary.agentCount > 0) {
    const sizeLabel =
      summary.agentBytes > 0
        ? ` (${formatStorageTotal(summary.agentBytes)})`
        : "";
    parts.push(`${summary.agentCount} agent${sizeLabel}`);
  }
  if (summary.unknownSizeCount > 0) {
    parts.push(`${summary.unknownSizeCount} unknown size`);
  }
  return parts.join(" · ");
}

/**
 * Merges file category totals across multiple origin sections into a single summary map.
 */
function mergeCategoryTotals(
  summary: ChatFilesSummary,
): Array<{ type: DownloadItemType; totalBytes: number }> {
  const totals = new Map<DownloadItemType, number>();
  for (const group of [...summary.userGroups, ...summary.agentGroups]) {
    if (group.totalBytes <= 0) continue;
    totals.set(group.type, (totals.get(group.type) ?? 0) + group.totalBytes);
  }
  return Array.from(totals.entries()).map(([type, totalBytes]) => ({
    type,
    totalBytes,
  }));
}

/**
 * Props for {@link OriginFileSection}.
 */
interface OriginSectionProps {
  sectionKey: "user" | "agent";
  title: string;
  count: number;
  bytes: number;
  groups: ChatFileGroup[];
  downloadingIds: Set<string>;
  onDownload: (item: ChatFileItem) => Promise<void>;
  onRequestDelete?: (item: ChatFileItem) => void;
}

/**
 * Collapsible section grouping downloadable chat files by their origin source.
 */
function OriginFileSection({
  sectionKey,
  title,
  count,
  bytes,
  groups,
  downloadingIds,
  onDownload,
  onRequestDelete,
}: OriginSectionProps) {
  if (groups.length === 0) return null;
  const defaultExpanded = groups.map((g) => `${sectionKey}-${g.type}`);

  return (
    <section className="space-y-1">
      <div className="flex items-center justify-between px-2 pt-2 pb-1">
        <div className="flex items-center gap-1.5">
          <h4 className="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
            {title}
          </h4>
          <Badge
            variant="secondary"
            className="h-4 shrink-0 px-1.5 py-0 font-mono text-[10px]"
          >
            {count}
          </Badge>
        </div>
        <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
          {formatStorageTotal(bytes)}
        </span>
      </div>

      <Accordion
        type="multiple"
        defaultValue={defaultExpanded}
        className="space-y-1"
      >
        {groups.map((group) => (
          <AccordionItem
            key={`${sectionKey}-${group.type}`}
            value={`${sectionKey}-${group.type}`}
            className="border-b-0"
          >
            <AccordionTrigger className="hover:bg-muted/50 rounded-md px-2 py-2 text-xs hover:no-underline">
              <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
                {renderFileTypeIcon(group.type, "size-4 shrink-0")}
                <span className="truncate font-medium">{group.label}</span>
                <Badge
                  variant="secondary"
                  className="h-4 shrink-0 px-1.5 py-0 font-mono text-[10px]"
                >
                  {group.items.length}
                </Badge>
                <span className="text-muted-foreground ml-auto shrink-0 font-mono text-[11px] tabular-nums">
                  {formatStorageTotal(group.totalBytes)}
                </span>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-0.5 pb-2">
              <ul className="space-y-1 pl-1">
                {group.items.map((item) => {
                  const sizeLabel = formatFileSize(item.sizeBytes);
                  const isDownloading = downloadingIds.has(item.id);
                  const canDownload = Boolean(
                    item.url || (item.attachmentId && item.hasKey),
                  );
                  const sourceLabel =
                    item.source ||
                    (item.origin === "agent" ? "Assistant" : "Upload");

                  return (
                    <li
                      key={item.id}
                      className="hover:bg-muted/40 flex items-center gap-2 rounded-md border px-2.5 py-2 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-xs leading-tight font-medium"
                          title={item.name}
                        >
                          {item.name}
                        </p>
                        <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-[10px]">
                          <span className="truncate">{sourceLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {sizeLabel ?? "Unknown"}
                          </span>
                        </div>
                      </div>
                      {canDownload && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground hover:text-foreground size-7 shrink-0 cursor-pointer"
                          disabled={isDownloading}
                          aria-label={`Download ${item.name}`}
                          onClick={() => void onDownload(item)}
                        >
                          {isDownloading ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Download className="size-3.5" />
                          )}
                        </Button>
                      )}
                      {onRequestDelete && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground hover:text-destructive size-7 shrink-0 cursor-pointer"
                          aria-label={`Delete ${item.name}`}
                          onClick={() => onRequestDelete(item)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}

/**
 * Right-sidebar panel displaying all user-uploaded and agent/MCP-generated files
 * for a chat, grouped into **User files** and **Agent files** sections with
 * nested file-type accordions and storage usage totals.
 *
 * @param props.summary - Precomputed grouped file summary for the chat.
 * @author Maruf Bepary
 */
export function ChatFilesPanel({ summary, onDelete }: ChatFilesPanelProps) {
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingDelete, setPendingDelete] = useState<ChatFileItem | null>(null);

  const handleDownload = useCallback(async (item: ChatFileItem) => {
    setDownloadingIds((prev) => new Set(prev).add(item.id));
    try {
      let targetUrl = item.url;
      if (!targetUrl && item.attachmentId && item.hasKey) {
        const res = await getAttachmentUrl(item.attachmentId);
        if (!res.ok) {
          toast.error("Failed to download file. Please try again.");
          return;
        }
        targetUrl = res.value.url;
      }
      if (!targetUrl) {
        toast.error("File URL is unavailable.");
        return;
      }
      await downloadFile(targetUrl, item.name);
    } catch {
      toast.error("Failed to download file. Please try again.");
    } finally {
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }, []);

  const breakdown = buildBreakdownText(summary);
  const categoryTotals = mergeCategoryTotals(summary);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-muted/30 flex shrink-0 items-center justify-between border-b px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Paperclip className="text-muted-foreground size-4 shrink-0" />
          <h3 className="truncate text-sm font-semibold">Files &amp; assets</h3>
          <Badge
            variant="secondary"
            className="h-4 shrink-0 px-1.5 py-0 font-mono text-[10px]"
          >
            {summary.totalCount}
          </Badge>
        </div>
      </div>

      <div className="bg-muted/20 shrink-0 border-b px-3 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
            <HardDrive className="size-3.5 shrink-0" />
            Total storage
          </span>
          <span className="text-foreground text-sm font-semibold tabular-nums">
            {formatStorageTotal(summary.totalBytes)}
          </span>
        </div>

        {summary.totalBytes > 0 && (
          <div
            className="bg-muted mt-2 flex h-1.5 w-full overflow-hidden rounded-full"
            aria-hidden="true"
          >
            {categoryTotals.map((entry) => (
              <div
                key={entry.type}
                className={SEGMENT_COLORS[entry.type]}
                style={{
                  width: `${Math.max((entry.totalBytes / summary.totalBytes) * 100, 2)}%`,
                }}
              />
            ))}
          </div>
        )}

        {breakdown && (
          <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">
            {breakdown}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {summary.totalCount === 0 ? (
          <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs">
            <Paperclip className="size-6 opacity-40" />
            <p>No attachments or assets in this chat yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <OriginFileSection
              sectionKey="user"
              title="User files"
              count={summary.userCount}
              bytes={summary.userBytes}
              groups={summary.userGroups}
              downloadingIds={downloadingIds}
              onDownload={handleDownload}
              onRequestDelete={onDelete ? setPendingDelete : undefined}
            />
            <OriginFileSection
              sectionKey="agent"
              title="Agent files"
              count={summary.agentCount}
              bytes={summary.agentBytes}
              groups={summary.agentGroups}
              downloadingIds={downloadingIds}
              onDownload={handleDownload}
              onRequestDelete={onDelete ? setPendingDelete : undefined}
            />
          </div>
        )}
      </div>

      {onDelete && pendingDelete && (
        <DeleteConfirmDialog
          isOpen
          onClose={() => setPendingDelete(null)}
          onConfirm={async () => {
            await onDelete(pendingDelete);
          }}
          title={`Delete "${pendingDelete.name}"?`}
          description={
            pendingDelete.kind === "attachment" || pendingDelete.attachmentId
              ? "This will permanently remove this file from the chat and storage. Agents in this chat will no longer be able to access it."
              : "This will remove this asset reference from the chat. Agents in this chat will no longer be able to access it."
          }
        />
      )}
    </div>
  );
}
