"use client";

import { AlertTriangle, Eye, Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { importData } from "@/actions/data-transfer/import-data";
import { ImportSummaryCard } from "@/components/settings/data-transfer/import-summary-card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DATA_TRANSFER_SECTION_META } from "@/lib/data-transfer/section-meta";
import {
  DATA_TRANSFER_SECTIONS,
  dataExportPayloadSchema,
  MAX_IMPORT_FILE_BYTES,
} from "@/schemas/data-transfer/data-transfer";
import type {
  ConflictStrategy,
  DataExportPayload,
  DataTransferSection,
  ImportDataSummary,
} from "@/types/schemas/data-transfer/data-transfer";

/**
 * Props for {@link ImportPanel}.
 */
interface ImportPanelProps {
  isBusy: boolean;
  onBusyChange: (busy: boolean) => void;
  onImported: (sections: DataTransferSection[]) => Promise<void>;
}

/**
 * Returns the item count for a given import bundle section.
 */
function getSectionCount(
  payload: DataExportPayload,
  section: DataTransferSection,
): number {
  const value = payload[section];
  if (!value) return 0;
  return Array.isArray(value) ? value.length : 1;
}

/**
 * Formats a Zod validation issue into a concise path-prefixed error message.
 */
function formatZodIssue(issue?: {
  path: PropertyKey[];
  message: string;
}): string {
  if (!issue) {
    return "Invalid export file format. Expected ai-client-export v1 JSON.";
  }
  const path = issue.path.map(String).join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

/**
 * Unified JSON workspace import panel with validation, preview (`dryRun`),
 * conflict resolution, and post-import summary breakdown.
 */
export function ImportPanel({
  isBusy,
  onBusyChange,
  onImported,
}: ImportPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<DataExportPayload | null>(null);
  const [selected, setSelected] = useState<Set<DataTransferSection>>(new Set());
  const [conflictStrategy, setConflictStrategy] =
    useState<ConflictStrategy>("skip");
  const [parseError, setParseError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportDataSummary | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [activeAction, setActiveAction] = useState<"preview" | "import" | null>(
    null,
  );

  const detectedSections = payload
    ? DATA_TRANSFER_SECTIONS.filter((s) => payload[s] !== undefined)
    : [];

  const handleFile = async (file: File) => {
    setParseError(null);
    setSummary(null);
    setPayload(null);
    setSelected(new Set());
    if (fileRef.current) {
      fileRef.current.value = "";
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setParseError("Import file is too large (max 25 MB).");
      return;
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(await file.text());
    } catch {
      setParseError("Import file is not valid JSON.");
      return;
    }

    const parsed = dataExportPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      setParseError(formatZodIssue(parsed.error.issues[0]));
      return;
    }

    const available = DATA_TRANSFER_SECTIONS.filter(
      (s) => parsed.data[s] !== undefined,
    );
    setPayload(parsed.data);
    setSelected(new Set(available));
  };

  const toggleSection = (section: DataTransferSection) => {
    setSummary(null);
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

  const runImport = async (dryRun: boolean) => {
    if (!payload || selected.size === 0 || isBusy) return;
    setActiveAction(dryRun ? "preview" : "import");
    onBusyChange(true);
    setParseError(null);
    try {
      const sections = Array.from(selected);
      const res = await importData({
        payload,
        sections,
        conflictStrategy,
        dryRun,
      });
      if (!res.ok) {
        setParseError(res.error.message || "Failed to import data.");
        toast.error(res.error.message || "Failed to import data");
        return;
      }
      setSummary(res.value);
      if (!dryRun) {
        toast.success("Import complete");
        await onImported(sections);
      }
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to import data";
      setParseError(msg);
      toast.error(msg);
    } finally {
      setActiveAction(null);
      onBusyChange(false);
    }
  };

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Import Workspace Data</CardTitle>
        <CardDescription>
          Upload an <code>ai-client-export</code> v1 JSON file to preview and
          import selected sections.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (isBusy) return;
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          disabled={isBusy}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center transition-colors ${
            isDragging
              ? "border-primary bg-primary/5"
              : "border-muted-foreground/30 hover:border-primary/60 hover:bg-muted/40"
          }`}
        >
          <Upload className="text-muted-foreground h-6 w-6" />
          <p className="text-sm font-medium">
            Drop a JSON export file here, or click to browse
          </p>
          <p className="text-muted-foreground text-xs">
            Supports single-entity exports and full workspace backups (max 25
            MB)
          </p>
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />

        {parseError && (
          <div
            role="alert"
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border p-3 text-sm"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {payload && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                Exported at {new Date(payload.exportedAt).toLocaleString()}
              </span>
              <Badge variant="outline">v{payload.version}</Badge>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {detectedSections.map((section) => {
                const meta = DATA_TRANSFER_SECTION_META[section];
                return (
                  <label
                    key={section}
                    className="hover:bg-muted/50 flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        checked={selected.has(section)}
                        onCheckedChange={() => toggleSection(section)}
                        disabled={isBusy}
                        aria-label={meta.label}
                      />
                      <span className="text-sm font-medium">{meta.label}</span>
                    </div>
                    <Badge
                      variant="secondary"
                      className="px-1.5 py-0 font-mono text-[10px]"
                    >
                      {getSectionCount(payload, section)}
                    </Badge>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="w-full space-y-1.5 sm:w-64">
                <span className="text-sm font-medium">Conflict handling</span>
                <Select
                  value={conflictStrategy}
                  onValueChange={(v) => {
                    setSummary(null);
                    setConflictStrategy(v as ConflictStrategy);
                  }}
                  disabled={isBusy}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="skip">Skip existing</SelectItem>
                    <SelectItem value="overwrite">
                      Overwrite existing
                    </SelectItem>
                    <SelectItem value="duplicate">Create copies</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void runImport(true)}
                  disabled={isBusy || selected.size === 0}
                  className="gap-2"
                >
                  {activeAction === "preview" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                  Preview
                </Button>
                <Button
                  type="button"
                  onClick={() => void runImport(false)}
                  disabled={isBusy || selected.size === 0}
                  className="gap-2"
                >
                  {activeAction === "import" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  Import Selected
                </Button>
              </div>
            </div>
          </div>
        )}

        {summary && <ImportSummaryCard summary={summary} />}
      </CardContent>
    </Card>
  );
}
