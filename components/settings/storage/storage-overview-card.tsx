"use client";

import { CheckCircle2, HardDrive, Sparkles } from "lucide-react";
import {
  formatSharePercent,
  STORAGE_SOURCE_META,
  STORAGE_SOURCE_ORDER,
} from "@/components/settings/storage/storage-visuals";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type {
  StorageSource,
  StorageSummary,
} from "@/types/settings/storage-stats";

interface StorageOverviewCardProps {
  summary: StorageSummary;
  activeSource: StorageSource | "all";
  onSelectSource: (source: StorageSource | "all") => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US");

/**
 * Hero summary card showing total storage footprint, workspace health badge,
 * deduplication note (when cloned attachments share S3 keys), and an interactive
 * segmented horizontal storage bar.
 */
export function StorageOverviewCard({
  summary,
  activeSource,
  onSelectSource,
}: StorageOverviewCardProps) {
  const cleanableBytes =
    summary.cleanup.staleUnlinkedBytes + summary.cleanup.failedKbDocBytes;
  const cleanableCount =
    summary.cleanup.staleUnlinkedCount + summary.cleanup.failedKbDocCount;
  const savedByDedup = Math.max(0, summary.totalBytes - summary.uniqueBytes);
  const { quota } = summary;
  const quotaBarClass =
    quota.percentUsed >= 100
      ? "bg-destructive"
      : quota.percentUsed >= 90
        ? "bg-orange-500"
        : quota.percentUsed >= 75
          ? "bg-amber-500"
          : "bg-primary";

  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-5 p-6">
        {quota.maxBytes !== null && (
          <div className="bg-muted/30 space-y-2 rounded-lg border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium">App Storage</span>
              <span className="text-muted-foreground tabular-nums">
                {formatStorageTotal(quota.usedBytes)} /{" "}
                {formatStorageTotal(quota.maxBytes)} (
                {Math.round(quota.percentUsed)}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="App storage capacity"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(quota.percentUsed)}
              className="bg-muted h-2 w-full overflow-hidden rounded-full"
            >
              <div
                className={cn("h-full transition-all", quotaBarClass)}
                style={{ width: `${Math.min(100, quota.percentUsed)}%` }}
              />
            </div>
            {quota.isFull && summary.totalFiles === 0 && (
              <p className="text-destructive text-xs">
                Your workspace has no files to delete. Ask an administrator to
                increase MAX_STORAGE_MB or free space from other accounts.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="bg-primary/10 text-primary flex size-12 shrink-0 items-center justify-center rounded-xl">
              <HardDrive className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground text-sm font-medium">
                Total Storage Used
              </p>
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-3xl font-bold tracking-tight tabular-nums">
                  {formatStorageTotal(summary.totalBytes)}
                </span>
                <span className="text-muted-foreground text-sm tabular-nums">
                  across {NUMBER_FORMAT.format(summary.totalFiles)}{" "}
                  {summary.totalFiles === 1 ? "file" : "files"}
                </span>
              </div>
              {savedByDedup > 0 && (
                <p className="text-muted-foreground text-xs">
                  Estimated physical size:{" "}
                  <span className="text-foreground font-medium tabular-nums">
                    {formatStorageTotal(summary.uniqueBytes)}
                  </span>{" "}
                  ({formatStorageTotal(savedByDedup)} saved by shared cloned
                  keys)
                </p>
              )}
            </div>
          </div>

          {cleanableCount > 0 ? (
            <Badge
              variant="secondary"
              className="w-fit gap-1.5 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            >
              <Sparkles className="size-3.5" />
              <span className="tabular-nums">
                {formatStorageTotal(cleanableBytes)} ready to clean
              </span>
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="w-fit gap-1.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="size-3.5" />
              <span>Tidy workspace</span>
            </Badge>
          )}
        </div>

        <div className="space-y-3">
          <div
            role="group"
            aria-label="Storage distribution bar"
            className="bg-muted flex h-4 w-full overflow-hidden rounded-full p-0.5"
          >
            {summary.totalBytes > 0 ? (
              STORAGE_SOURCE_ORDER.map((source) => {
                const bucket = summary.bySource[source];
                if (bucket.bytes <= 0) return null;
                const meta = STORAGE_SOURCE_META[source];
                const widthPct = Math.max(
                  2,
                  (bucket.bytes / summary.totalBytes) * 100,
                );
                const isDimmed =
                  activeSource !== "all" && activeSource !== source;

                return (
                  <Tooltip key={source}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={activeSource === source}
                        onClick={() =>
                          onSelectSource(
                            activeSource === source ? "all" : source,
                          )
                        }
                        aria-label={`Filter by ${meta.label}: ${formatStorageTotal(bucket.bytes)}`}
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: meta.color,
                        }}
                        className={cn(
                          "focus-visible:ring-ring h-full transition-opacity first:rounded-l-full last:rounded-r-full focus-visible:ring-2 focus-visible:outline-none",
                          isDimmed
                            ? "opacity-30 hover:opacity-70"
                            : "hover:opacity-90",
                        )}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className="size-2 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="font-medium">{meta.label}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {formatStorageTotal(bucket.bytes)} (
                          {formatSharePercent(bucket.bytes, summary.totalBytes)}
                          )
                        </span>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                );
              })
            ) : (
              <div className="text-muted-foreground flex h-full w-full items-center justify-center text-[10px]">
                No files stored yet
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {STORAGE_SOURCE_ORDER.map((source) => {
              const bucket = summary.bySource[source];
              const meta = STORAGE_SOURCE_META[source];
              const isSelected = activeSource === source;

              return (
                <button
                  key={source}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectSource(isSelected ? "all" : source)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors",
                    isSelected
                      ? "border-primary bg-primary/10 text-foreground"
                      : "bg-muted/30 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="font-medium">{meta.shortLabel}</span>
                  <span className="tabular-nums">
                    {formatStorageTotal(bucket.bytes)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
