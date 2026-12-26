"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { DATA_TRANSFER_SECTION_META } from "@/lib/data-transfer/section-meta";
import { DATA_TRANSFER_SECTIONS } from "@/schemas/data-transfer/data-transfer";
import type { DataTransferSection } from "@/types/schemas/data-transfer/data-transfer";

/**
 * Props for {@link ExportPanel}.
 */
interface ExportPanelProps {
  counts: Record<DataTransferSection, number>;
  isBusy: boolean;
  onBusyChange: (busy: boolean) => void;
}

/**
 * Selective workspace data export panel for `/settings/data`.
 */
export function ExportPanel({
  counts,
  isBusy,
  onBusyChange,
}: ExportPanelProps) {
  const [selected, setSelected] = useState<Set<DataTransferSection>>(
    () => new Set(DATA_TRANSFER_SECTIONS),
  );

  const toggleSection = (section: DataTransferSection) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(section)) {
        next.delete(section);
      } else {
        next.add(section);
      }
      return next;
    });
  };

  const handleExport = async () => {
    if (selected.size === 0 || isBusy) return;
    onBusyChange(true);
    try {
      const dateStamp = new Date().toISOString().slice(0, 10);
      await exportEntityToJson(
        { sections: Array.from(selected) },
        "ai-client-export",
        dateStamp,
      );
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <Card className="shadow-none">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle>Export Workspace Data</CardTitle>
          <CardDescription>
            Choose which sections to include in your JSON backup.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => setSelected(new Set(DATA_TRANSFER_SECTIONS))}
          >
            Select All
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy || selected.size === 0}
            onClick={() => setSelected(new Set())}
          >
            Clear
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {DATA_TRANSFER_SECTIONS.map((section) => {
            const meta = DATA_TRANSFER_SECTION_META[section];
            const isChecked = selected.has(section);
            return (
              <label
                key={section}
                className="hover:bg-muted/50 flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors"
              >
                <Checkbox
                  checked={isChecked}
                  onCheckedChange={() => toggleSection(section)}
                  disabled={isBusy}
                  aria-label={meta.label}
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm leading-tight font-medium">
                      {meta.label}
                    </span>
                    <Badge
                      variant="secondary"
                      className="px-1.5 py-0 font-mono text-[10px]"
                    >
                      {counts[section] ?? 0}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {meta.description}
                  </p>
                </div>
              </label>
            );
          })}
        </div>

        <p className="text-muted-foreground text-xs">
          Excluded for security and size: uploaded files and attachments,
          knowledge base documents and vectors, workflow run logs, OAuth tokens,
          account credentials, provider API keys/headers, MCP headers/secrets,
          workflow webhook secrets, and sensitive HTTP request header values.
        </p>

        <Button
          type="button"
          onClick={() => void handleExport()}
          disabled={isBusy || selected.size === 0}
          className="gap-2"
        >
          {isBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Export Selected (JSON)
        </Button>
      </CardContent>
    </Card>
  );
}
