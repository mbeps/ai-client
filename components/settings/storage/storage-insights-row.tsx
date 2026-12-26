"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Sparkles,
  Trash2,
  Unlink,
} from "lucide-react";
import { useState } from "react";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type { StorageSummary } from "@/types/settings/storage-stats";

/**
 * Targeted storage cleanup action category.
 */
type CleanupTarget = "stale_unlinked" | "failed_kb_docs";

/**
 * Props for {@link StorageInsightsRow}.
 */
interface StorageInsightsRowProps {
  summary: StorageSummary;
  onCleanup: (target: CleanupTarget) => Promise<void>;
  isCleaning: boolean;
}

/**
 * Displays the per-user Storage Limit capacity card (always visible, showing
 * available storage against the configured max limit or Unlimited) side-by-side
 * with the Quick Cleanup card for removing stale unlinked files and failed KB documents.
 */
export function StorageInsightsRow({
  summary,
  onCleanup,
  isCleaning,
}: StorageInsightsRowProps) {
  const [confirmTarget, setConfirmTarget] = useState<CleanupTarget | null>(
    null,
  );

  const {
    staleUnlinkedCount,
    staleUnlinkedBytes,
    failedKbDocCount,
    failedKbDocBytes,
  } = summary.cleanup;
  const hasCleanupItems = staleUnlinkedCount > 0 || failedKbDocCount > 0;

  const { quota } = summary;
  const availableBytes =
    quota.maxBytes !== null
      ? Math.max(0, quota.maxBytes - quota.usedBytes)
      : null;
  const quotaBarClass =
    quota.percentUsed >= 100
      ? "bg-destructive"
      : quota.percentUsed >= 90
        ? "bg-orange-500"
        : quota.percentUsed >= 75
          ? "bg-amber-500"
          : "bg-primary";

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Database className="text-muted-foreground size-4 shrink-0" />
              <CardTitle className="text-base leading-tight">
                Storage Limit
              </CardTitle>
            </div>
            <CardDescription>Available space in your account</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center space-y-3 pt-0">
            {availableBytes !== null && quota.maxBytes !== null ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold tracking-tight tabular-nums">
                      {formatStorageTotal(availableBytes)}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      available of {formatStorageTotal(quota.maxBytes)}
                    </span>
                  </div>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {formatStorageTotal(quota.usedBytes)} /{" "}
                    {formatStorageTotal(quota.maxBytes)} (
                    {Math.round(quota.percentUsed)}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Storage capacity"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(quota.percentUsed)}
                  className="bg-muted h-2.5 w-full overflow-hidden rounded-full"
                >
                  <div
                    className={cn("h-full transition-all", quotaBarClass)}
                    style={{ width: `${Math.min(100, quota.percentUsed)}%` }}
                  />
                </div>
                {quota.isFull && summary.totalFiles === 0 && (
                  <p className="text-destructive text-xs">
                    Your workspace has no files to delete. Ask an administrator
                    to increase MAX_STORAGE_MB.
                  </p>
                )}
              </>
            ) : (
              <div className="bg-muted/20 flex items-center justify-between gap-3 rounded-lg border px-4 py-3">
                <div className="space-y-0.5">
                  <p className="text-2xl font-bold tracking-tight">Unlimited</p>
                  <p className="text-muted-foreground text-xs">
                    No maximum storage limit configured
                  </p>
                </div>
                <div className="text-right text-xs tabular-nums">
                  <p className="font-semibold">
                    {formatStorageTotal(quota.usedBytes)}
                  </p>
                  <p className="text-muted-foreground">total used</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="text-muted-foreground size-4 shrink-0" />
              <CardTitle className="text-base leading-tight">
                Quick Cleanup
              </CardTitle>
            </div>
            <CardDescription>
              Safely remove leftover files without touching active chats
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center pt-0">
            {hasCleanupItems ? (
              <div className="grid grid-cols-1 gap-3">
                {staleUnlinkedCount > 0 && (
                  <div className="bg-muted/20 flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        <Unlink className="size-4" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm leading-tight font-medium">
                          Stale unlinked uploads
                        </p>
                        <p className="text-muted-foreground text-xs tabular-nums">
                          {staleUnlinkedCount}{" "}
                          {staleUnlinkedCount === 1 ? "file" : "files"} ·{" "}
                          {formatStorageTotal(staleUnlinkedBytes)} (older than
                          24h)
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isCleaning}
                      onClick={() => setConfirmTarget("stale_unlinked")}
                      className="shrink-0"
                    >
                      <Trash2 className="mr-1.5 size-3.5" />
                      Clean up
                    </Button>
                  </div>
                )}

                {failedKbDocCount > 0 && (
                  <div className="bg-muted/20 flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="size-4" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm leading-tight font-medium">
                          Failed KB documents
                        </p>
                        <p className="text-muted-foreground text-xs tabular-nums">
                          {failedKbDocCount}{" "}
                          {failedKbDocCount === 1 ? "document" : "documents"} ·{" "}
                          {formatStorageTotal(failedKbDocBytes)}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isCleaning}
                      onClick={() => setConfirmTarget("failed_kb_docs")}
                      className="shrink-0"
                    >
                      <Trash2 className="mr-1.5 size-3.5" />
                      Clean up
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-center sm:flex-row sm:text-left">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm leading-tight font-medium">
                    Everything looks tidy!
                  </p>
                  <p className="text-muted-foreground text-xs">
                    No stale unlinked uploads or failed knowledge base documents
                    need attention right now.
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {confirmTarget && (
        <DeleteConfirmDialog
          isOpen
          onClose={() => setConfirmTarget(null)}
          onConfirm={() => onCleanup(confirmTarget)}
          loading={isCleaning}
          title={
            confirmTarget === "stale_unlinked"
              ? "Clean up stale unlinked uploads?"
              : "Delete failed KB documents?"
          }
          description={
            confirmTarget === "stale_unlinked"
              ? `This permanently deletes ${staleUnlinkedCount} unlinked ${staleUnlinkedCount === 1 ? "file" : "files"} older than 24 hours (${formatStorageTotal(staleUnlinkedBytes)}). Active uploads and chat attachments are not affected.`
              : `This permanently removes ${failedKbDocCount} failed knowledge base ${failedKbDocCount === 1 ? "document" : "documents"} (${formatStorageTotal(failedKbDocBytes)}) along with their stored files.`
          }
          confirmLabel="Clean up"
          confirmLoadingLabel="Cleaning..."
        />
      )}
    </>
  );
}
