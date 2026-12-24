"use client";

import { toast } from "sonner";
import { exportData } from "@/actions/data-transfer/export-data";
import {
  downloadJson,
  sanitizeExportFilename,
} from "@/lib/data-transfer/download-json";
import type { ExportDataInput } from "@/types/schemas/data-transfer/data-transfer";

/**
 * Exports one or more workspace entities via the unified `exportData` Server Action,
 * triggers a browser JSON download, and shows a toast notification for success or failure.
 *
 * @param input - Export sections and optional entity ID filters.
 * @param filenamePrefix - Filename prefix (e.g. `"chat"`, `"project"`).
 * @param label - Optional human-readable entity label appended to the filename.
 * @returns `true` if the export succeeded and download was triggered, `false` otherwise.
 */
export async function exportEntityToJson(
  input: ExportDataInput,
  filenamePrefix: string,
  label?: string,
): Promise<boolean> {
  try {
    const res = await exportData(input);
    if (!res.ok) {
      toast.error(res.error.message || "Failed to export data");
      return false;
    }
    const filename = sanitizeExportFilename(filenamePrefix, label);
    downloadJson(filename, res.value);
    toast.success(`Exported ${filename}`);
    return true;
  } catch (error) {
    toast.error(
      error instanceof Error ? error.message : "Failed to export data",
    );
    return false;
  }
}
