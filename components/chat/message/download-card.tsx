"use client";

import {
  Archive,
  Download,
  Eye,
  FileAudio,
  FileCode,
  FileDown,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { downloadFile } from "@/lib/utils/download-file";
import { formatFileSize } from "@/lib/utils/format-file-size";
import type {
  DownloadItem,
  DownloadItemType,
} from "@/types/download/download-item";

/**
 * Props for the DownloadCard component.
 */
interface DownloadCardProps {
  /** The downloadable item metadata to display and action. */
  item: DownloadItem;
  /** Optional creation timestamp to display. */
  createdAt?: Date | string;
  /** Optional extra classes. */
  className?: string;
  /** Optional callback to open an S3-persisted spreadsheet in the canvas panel. */
  onPreviewArtifact?: (item: DownloadItem) => void;
}

/**
 * Human-readable labels for file categories.
 */
const TYPE_LABELS: Record<DownloadItemType, string> = {
  spreadsheet: "Spreadsheet",
  document: "Document",
  archive: "Archive",
  code: "Data / Code",
  image: "Image",
  audio: "Audio",
  video: "Video",
  file: "File",
};

/**
 * Renders an interactive button/card embedded in assistant responses that offers
 * downloadable material (e.g. spreadsheets, reports, storage links, archives).
 * Styled consistently with CanvasCard.
 *
 * @param props - Download item data, optional date, custom className, and preview callback.
 * @returns An accessible card with icon, title, type/size label, Download, and optional Preview button.
 * @author Maruf Bepary
 */
export function DownloadCard({
  item,
  createdAt,
  className,
  onPreviewArtifact,
}: DownloadCardProps) {
  const [isDownloading, setIsDownloading] = useState(false);

  const typeLabel = TYPE_LABELS[item.type] ?? "File";
  const sizeLabel = formatFileSize(item.size);
  const canPreviewSpreadsheet = Boolean(
    item.type === "spreadsheet" && item.attachmentId && onPreviewArtifact,
  );

  const formattedDate = useMemo(() => {
    const rawDate = createdAt || item.createdAt;
    if (!rawDate) return null;
    try {
      const date = typeof rawDate === "string" ? new Date(rawDate) : rawDate;
      if (Number.isNaN(date.getTime())) return null;
      return new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
    } catch {
      return null;
    }
  }, [createdAt, item.createdAt]);

  const handleTriggerDownload = useCallback(async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      let targetUrl = item.url;
      if (!targetUrl && item.attachmentId) {
        const res = await getAttachmentUrl(item.attachmentId);
        if (!res.ok) {
          toast.error("Failed to download file. Please try again.");
          return;
        }
        targetUrl = res.value.url;
      }
      if (!targetUrl) {
        toast.error("Failed to download file. Please try again.");
        return;
      }
      await downloadFile(targetUrl, item.title);
    } catch {
      toast.error("Failed to download file. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  }, [item.url, item.attachmentId, item.title, isDownloading]);

  const renderIcon = () => {
    switch (item.type) {
      case "spreadsheet":
        return <FileSpreadsheet className="size-5 text-emerald-500" />;
      case "document":
        return <FileText className="text-primary size-5" />;
      case "archive":
        return <Archive className="size-5 text-amber-500" />;
      case "code":
        return <FileCode className="size-5 text-sky-500" />;
      case "image":
        return <FileImage className="size-5 text-rose-500" />;
      case "audio":
        return <FileAudio className="size-5 text-purple-500" />;
      case "video":
        return <FileVideo className="size-5 text-indigo-500" />;
      default:
        return <FileDown className="text-primary size-5" />;
    }
  };

  return (
    <div
      className={cn(
        "group my-3 flex w-full items-center justify-between gap-2 rounded-xl border p-3 text-left transition-all",
        "border-border/70 bg-card/70 hover:border-border hover:bg-card hover:shadow-xs",
        className,
      )}
    >
      <button
        type="button"
        disabled={isDownloading}
        aria-label={`Download ${item.title}`}
        onClick={handleTriggerDownload}
        className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="border-border/50 bg-background/80 flex size-10 shrink-0 items-center justify-center rounded-lg border shadow-xs">
            {renderIcon()}
          </div>

          <div className="min-w-0 flex-1">
            <h4 className="text-foreground truncate text-sm font-medium">
              {item.title}
            </h4>
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <span>{typeLabel}</span>
              {sizeLabel && (
                <>
                  <span className="text-muted-foreground/40">•</span>
                  <span>{sizeLabel}</span>
                </>
              )}
              {item.source && !sizeLabel && (
                <>
                  <span className="text-muted-foreground/40">•</span>
                  <span>{item.source}</span>
                </>
              )}
              {formattedDate && (
                <>
                  <span className="text-muted-foreground/40">•</span>
                  <span>{formattedDate}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <span
          className={cn(
            buttonVariants({ size: "sm" }),
            "bg-primary text-primary-foreground group-hover:bg-primary/90 flex shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium shadow-xs transition-all",
          )}
        >
          {isDownloading ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              <span>Downloading...</span>
            </>
          ) : (
            <>
              <Download className="size-3.5" />
              <span>Download</span>
            </>
          )}
        </span>
      </button>

      {canPreviewSpreadsheet && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 cursor-pointer rounded-full px-3 text-xs"
          aria-label={`Preview ${item.title}`}
          onClick={() => onPreviewArtifact?.(item)}
        >
          <Eye className="size-3.5" />
          <span>Preview</span>
        </Button>
      )}
    </div>
  );
}
