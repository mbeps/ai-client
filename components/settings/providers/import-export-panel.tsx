"use client";

import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { exportData } from "@/actions/data-transfer/export-data";
import { importData } from "@/actions/data-transfer/import-data";
import { Button } from "@/components/ui/button";
import { useApiError } from "@/hooks/use-api-error";
import {
  downloadJson,
  sanitizeExportFilename,
} from "@/lib/data-transfer/download-json";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import {
  dataExportPayloadSchema,
  MAX_IMPORT_FILE_BYTES,
} from "@/schemas/data-transfer/data-transfer";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Represents import export panel props.
 *
 * @author Maruf Bepary
 */
type ImportExportPanelProps = {
  providers: AiProviderRow[];
  onRefresh: () => Promise<void>;
};

/**
 * Provides buttons to export and import the complete provider registry and model configurations.
 * Allows users to backup their setup or migrate between environments.
 *
 * @param props.providers - Current list of providers to include in export.
 * @param props.onRefresh - Callback to refresh after import.
 * @author Maruf Bepary
 */
export function ImportExportPanel({
  providers,
  onRefresh,
}: ImportExportPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const { handleApiError } = useApiError();

  const exportAll = async (): Promise<void> => {
    setIsBusy(true);
    try {
      const res = await exportData({ sections: ["providers"] });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to export registry");
        return;
      }
      downloadJson("provider-registry.json", res.value);
      toast.success("Registry exported");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export registry",
      );
    } finally {
      setIsBusy(false);
    }
  };

  const exportSingleProvider = async (
    providerId: string,
    providerName: string,
  ): Promise<void> => {
    setIsBusy(true);
    try {
      const res = await exportData({
        sections: ["providers"],
        filters: { providerIds: [providerId] },
      });
      if (!res.ok) {
        toast.error(res.error.message || "Failed to export provider");
        return;
      }
      downloadJson(sanitizeExportFilename("provider", providerName), res.value);
      toast.success(`Exported ${providerName}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export provider",
      );
    } finally {
      setIsBusy(false);
    }
  };

  const importFile = async (file: File): Promise<void> => {
    setIsBusy(true);
    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        toast.error("Import file is too large (max 25 MB)");
        return;
      }
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        toast.error("Import file is not valid JSON");
        return;
      }
      const parsed = dataExportPayloadSchema.safeParse(json);
      if (!parsed.success) {
        toast.error(parsed.error.issues[0]?.message ?? "Invalid registry file");
        return;
      }
      const res = await importData({
        payload: parsed.data,
        sections: ["providers"],
        conflictStrategy: "overwrite",
      });
      if (!res.ok) {
        if (!handleApiError(res.error)) {
          toast.error(res.error.message || "Failed to import registry");
        }
        return;
      }
      const { created, updated, skipped } = res.value.counts.providers;
      invalidateProviderRegistryCache(undefined, { silent: true });
      await onRefresh();

      const message =
        updated > 0
          ? `Imported: ${created} created, ${updated} updated, ${skipped} skipped`
          : `Imported: ${created} providers`;
      toast.success(message);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to import registry",
      );
    } finally {
      setIsBusy(false);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-base font-semibold">Import / Export</h3>
        <p className="text-muted-foreground text-sm">
          Export provider registry snapshots or import model/provider
          definitions.
        </p>
      </div>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => void exportAll()}
            disabled={isBusy}
          >
            <Download className="mr-2 h-4 w-4" />
            Export All
          </Button>

          <Button
            variant="outline"
            onClick={() => fileRef.current?.click()}
            disabled={isBusy}
          >
            <Upload className="mr-2 h-4 w-4" />
            Import
          </Button>

          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              void importFile(file);
            }}
          />
        </div>

        {providers.length > 0 && (
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-medium">
              Per-provider export
            </p>
            <div className="flex flex-wrap gap-2">
              {providers.map((provider) => (
                <Button
                  key={provider.id}
                  variant="ghost"
                  size="sm"
                  disabled={isBusy}
                  onClick={() =>
                    void exportSingleProvider(provider.id, provider.name)
                  }
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {provider.name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
