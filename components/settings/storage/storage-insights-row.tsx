"use client";

import {
  AlertTriangle,
  CheckCircle2,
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
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type { StorageSummary } from "@/types/settings/storage-stats";

type CleanupTarget = "stale_unlinked" | "failed_kb_docs";

interface StorageInsightsRowProps {
  summary: StorageSummary;
  onCleanup: (target: CleanupTarget) => Promise<void>;
  isCleaning: boolean;
}

/**
 * Displays the Quick Cleanup card for safely removing stale unlinked files
 * and failed KB documents.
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
  const hasBothCleanupItems = staleUnlinkedCount > 0 && failedKbDocCount > 0;

  return (
    <>
      <Card>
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
        <CardContent className="pt-0">
          {hasCleanupItems ? (
            <div
              className={`grid grid-cols-1 gap-3 ${hasBothCleanupItems ? "md:grid-cols-2" : ""}`}
            >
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

      <DeleteConfirmDialog
        isOpen={confirmTarget !== null}
        onClose={() => setConfirmTarget(null)}
        onConfirm={async () => {
          if (!confirmTarget) return;
          await onCleanup(confirmTarget);
        }}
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
    </>
  );
}
