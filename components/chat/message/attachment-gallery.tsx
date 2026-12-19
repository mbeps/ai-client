"use client";

import {
  AlertCircle,
  Download,
  FileSpreadsheet,
  FileText,
  RotateCcw,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import { downloadFile } from "@/lib/utils/download-file";
import type { Attachment } from "@/types/attachment/attachment";

/**
 * Represents attachment gallery props.
 *
 * @author Maruf Bepary
 */
interface AttachmentGalleryProps {
  attachments: Attachment[];
}

/**
 * Renders the attachment chip row for a user message.
 * Resolves presigned S3 URLs for attachments that have only a key (no dataUrl or url).
 * Images render as thumbnails with hover filename overlay;
 * documents/spreadsheets render as labelled download chips.
 *
 * @param props.attachments - Attachments to render.
 */
export function AttachmentGallery({ attachments }: AttachmentGalleryProps) {
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const resolvedIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchAttachmentUrls = useCallback(async (targets: Attachment[]) => {
    if (targets.length === 0) return;

    for (const att of targets) {
      resolvedIdsRef.current.add(att.id);
    }

    const results = await Promise.all(
      targets.map(async (att) => {
        try {
          const res = await getAttachmentUrl(att.id);
          if (res.ok) {
            return { id: att.id, url: res.value.url, ok: true as const };
          }
          return { id: att.id, ok: false as const };
        } catch {
          return { id: att.id, ok: false as const };
        }
      }),
    );

    if (!mountedRef.current) return;

    const urls: Record<string, string> = {};
    const failed: string[] = [];
    for (const r of results) {
      if (r.ok) {
        urls[r.id] = r.url;
      } else {
        resolvedIdsRef.current.delete(r.id);
        failed.push(r.id);
      }
    }

    if (Object.keys(urls).length > 0) {
      setResolvedUrls((prev) => ({ ...prev, ...urls }));
    }
    if (failed.length > 0) {
      setFailedIds((prev) => {
        const next = { ...prev };
        for (const id of failed) next[id] = true;
        return next;
      });
    }
  }, []);

  useEffect(() => {
    if (!attachments || attachments.length === 0) return;

    const unresolvedAtts = attachments.filter(
      (att) =>
        att.key &&
        !att.dataUrl &&
        !att.url &&
        !resolvedIdsRef.current.has(att.id) &&
        !failedIds[att.id],
    );
    if (unresolvedAtts.length === 0) return;

    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await fetchAttachmentUrls(unresolvedAtts);
    })();

    return () => {
      cancelled = true;
    };
  }, [attachments, failedIds, fetchAttachmentUrls]);

  const handleRetry = useCallback(
    (att: Attachment) => {
      resolvedIdsRef.current.delete(att.id);
      setFailedIds((prev) => {
        const next = { ...prev };
        delete next[att.id];
        return next;
      });
      void fetchAttachmentUrls([att]);
    },
    [fetchAttachmentUrls],
  );

  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="mb-2 flex flex-col gap-2">
      {["file", "image"].map((type) => {
        const group = attachments.filter((att) =>
          type === "image" ? att.type === "image" : att.type !== "image",
        );
        if (group.length === 0) return null;

        return (
          <div key={type} className="flex flex-wrap items-start gap-2">
            {group.map((att) => {
              const displayUrl = att.url || att.dataUrl || resolvedUrls[att.id];
              const hasFailed = Boolean(failedIds[att.id]);

              if (att.type === "image") {
                if (displayUrl) {
                  return (
                    <div key={att.id} className="group/att relative">
                      <Image
                        src={displayUrl}
                        alt={att.name}
                        width={256}
                        height={192}
                        className="max-h-48 max-w-64 rounded-lg border object-cover"
                        unoptimized
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition-opacity group-hover/att:opacity-100">
                        {att.name}
                      </span>
                    </div>
                  );
                }

                if (hasFailed) {
                  return (
                    <button
                      key={att.id}
                      type="button"
                      aria-label={`Retry loading ${att.name}`}
                      onClick={() => handleRetry(att)}
                      className="bg-muted/50 hover:bg-muted text-muted-foreground flex h-24 w-44 flex-col items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs transition-colors"
                    >
                      <AlertCircle className="text-destructive h-4 w-4" />
                      <span className="max-w-full truncate">{att.name}</span>
                      <span className="inline-flex items-center gap-1 font-medium">
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={att.id}
                    className="bg-muted/50 h-48 w-64 animate-pulse rounded-lg border"
                  />
                );
              }

              const AttIcon =
                att.type === "spreadsheet" ? FileSpreadsheet : FileText;
              if (displayUrl) {
                return (
                  <a
                    key={att.id}
                    href={displayUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      downloadFile(displayUrl, att.name).catch(() =>
                        toast.error(
                          "Failed to download file. Please try again.",
                        ),
                      );
                    }}
                    className="bg-muted/50 hover:bg-muted flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors"
                  >
                    <AttIcon className="text-muted-foreground h-4 w-4 shrink-0" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <Download className="text-muted-foreground h-3 w-3 shrink-0" />
                  </a>
                );
              }

              if (hasFailed) {
                return (
                  <button
                    key={att.id}
                    type="button"
                    aria-label={`Retry loading ${att.name}`}
                    onClick={() => handleRetry(att)}
                    className="bg-muted/50 hover:bg-muted text-muted-foreground flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors"
                  >
                    <AlertCircle className="text-destructive h-4 w-4 shrink-0" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <RotateCcw className="h-3 w-3 shrink-0" />
                  </button>
                );
              }

              return (
                <div
                  key={att.id}
                  className="bg-muted/50 flex animate-pulse items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <AttIcon className="text-muted-foreground h-4 w-4 shrink-0" />
                  <span className="text-muted-foreground max-w-[160px] truncate">
                    {att.name}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
