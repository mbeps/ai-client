"use client";

import { CheckCircle2 } from "lucide-react";
import { DATA_TRANSFER_SECTION_META } from "@/lib/data-transfer/section-meta";
import { DATA_TRANSFER_SECTIONS } from "@/schemas/data-transfer/data-transfer";
import type { ImportDataSummary } from "@/types/schemas/data-transfer/data-transfer";

/**
 * Props for {@link ImportSummaryCard}.
 */
interface ImportSummaryCardProps {
  summary: ImportDataSummary;
}

/**
 * Displays per-section created/updated/skipped counts and warnings for a
 * dry-run preview or completed workspace import.
 */
export function ImportSummaryCard({ summary }: ImportSummaryCardProps) {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <CheckCircle2 className="text-primary h-4 w-4" />
        <span>
          {summary.dryRun
            ? "Preview Breakdown (no changes saved)"
            : "Import Summary"}
        </span>
      </div>
      <div className="grid gap-1.5 text-xs sm:grid-cols-2">
        {DATA_TRANSFER_SECTIONS.map((section) => {
          const c = summary.counts[section];
          if (c.created === 0 && c.updated === 0 && c.skipped === 0) {
            return null;
          }
          return (
            <div
              key={section}
              className="bg-muted/40 flex items-center justify-between rounded px-2.5 py-1.5"
            >
              <span className="font-medium">
                {DATA_TRANSFER_SECTION_META[section].label}
              </span>
              <span className="text-muted-foreground font-mono">
                +{c.created} / ~{c.updated} / ↷{c.skipped}
              </span>
            </div>
          );
        })}
      </div>
      {summary.warnings.length > 0 && (
        <ul className="space-y-1 text-xs text-amber-600 dark:text-amber-400">
          {summary.warnings.map((w) => (
            <li key={w}>• {w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
