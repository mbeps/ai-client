"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { deleteModel } from "@/actions/models/delete-model";
import { updateModels } from "@/actions/models/update-model";
import { ModelTableBulkActions } from "@/components/settings/providers/model-table/model-table-bulk-actions";
import { ModelTableFilterToolbar } from "@/components/settings/providers/model-table/model-table-filter-toolbar";
import { ModelTableModals } from "@/components/settings/providers/model-table/model-table-modals";
import { ModelTableRow } from "@/components/settings/providers/model-table/model-table-row";
import { matchesModelFilters } from "@/components/settings/providers/model-table/model-table-utils";
import {
  useModelTableActions,
  useModelTableFilters,
  useModelTableModals,
} from "@/components/settings/providers/model-table/use-model-table-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROUTES } from "@/config/routes";
import type { ModelFilters } from "@/types/components/settings/providers/model-table/model-table-utils";
import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Represents model table props.
 *
 * @author Maruf Bepary
 */
type ModelTableProps = {
  models: AiModelRow[];
  providers: AiProviderRow[];
  onRefresh: () => Promise<void>;
};

/**
 * Table-based UI for managing AI models across all providers.
 * Displays model metadata (name, provider, type) and provides inline actions
 * (enable/disable, edit, delete, and test).
 * Includes bulk actions like enabling/disabling all models or providers.
 *
 * @param props.models - Array of models to display and manage.
 * @param props.providers - Available providers for assigning models.
 * @param props.onRefresh - Callback to refresh model list after mutations.
 * @author Maruf Bepary
 */
export function ModelTable({ models, providers, onRefresh }: ModelTableProps) {
  const {
    search,
    setSearch,
    providerFilter,
    setProviderFilter,
    statusFilter,
    setStatusFilter,
    typeFilter,
    setTypeFilter,
  } = useModelTableFilters();
  const {
    modelToDelete,
    setModelToDelete,
    isBulkDeleteConfirmOpen,
    setIsBulkDeleteConfirmOpen,
  } = useModelTableModals();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const providerNameById = useMemo(
    () =>
      Object.fromEntries(
        providers.map((provider) => [provider.id, provider.name]),
      ),
    [providers],
  );

  const filteredModels = useMemo(() => {
    const filters: ModelFilters = {
      search,
      providerFilter,
      statusFilter,
      typeFilter,
    };

    const filtered = models.filter((model) => {
      const providerName = providerNameById[model.providerId] ?? "";
      return matchesModelFilters(model, filters, providerName);
    });

    return [...filtered].sort((a, b) => {
      const aProvider = providerNameById[a.providerId] ?? "";
      const bProvider = providerNameById[b.providerId] ?? "";
      if (aProvider !== bProvider) return aProvider.localeCompare(bProvider);
      return a.label.localeCompare(b.label);
    });
  }, [
    models,
    providerFilter,
    providerNameById,
    search,
    typeFilter,
    statusFilter,
  ]);

  const visibleSelectedIds = useMemo(
    () =>
      new Set(
        filteredModels.filter((m) => selectedIds.has(m.id)).map((m) => m.id),
      ),
    [filteredModels, selectedIds],
  );

  const { busyModelId, runModelAction, handleBulkAction, executeBulkDelete } =
    useModelTableActions(
      onRefresh,
      visibleSelectedIds,
      setSelectedIds,
      setIsBulkDeleteConfirmOpen,
    );

  const toggleSelectAll = useCallback(() => {
    if (
      filteredModels.length > 0 &&
      visibleSelectedIds.size === filteredModels.length
    ) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const m of filteredModels) {
          next.delete(m.id);
        }
        return next;
      });
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const m of filteredModels) {
        next.add(m.id);
      }
      return next;
    });
  }, [filteredModels, visibleSelectedIds.size]);

  const handleToggleEnabled = useCallback(
    (model: AiModelRow, checked: boolean) =>
      void runModelAction(model.id, async () => {
        const res = await updateModels(model.id, { isEnabled: checked });
        if (!res.ok) throw new Error(res.error.message);
      }),
    [runModelAction],
  );

  const toggleSelectOne = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  return (
    <div className="min-w-0 space-y-4">
      {/* Filter Row */}
      <ModelTableFilterToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        providerFilter={providerFilter}
        onProviderFilterChange={setProviderFilter}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        providers={providers}
      />

      {/* Actions Row */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <span>
              {filteredModels.length}{" "}
              {filteredModels.length === 1 ? "model" : "models"} found
            </span>
            {visibleSelectedIds.size > 0 && (
              <Badge variant="secondary" className="font-mono text-xs">
                {visibleSelectedIds.size} selected
              </Badge>
            )}
          </div>

          {visibleSelectedIds.size > 0 && (
            <ModelTableBulkActions
              isBusy={busyModelId === "bulk"}
              onBulkAction={(action) => void handleBulkAction(action)}
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {providers.length === 0 ? (
            <Button size="sm" disabled>
              <Plus className="mr-2 h-4 w-4" />
              Add Model
            </Button>
          ) : (
            <Button size="sm" asChild>
              <Link href={ROUTES.SETTINGS.MODELS.new}>
                <Plus className="mr-2 h-4 w-4" />
                Add Model
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-md border">
        <Table className="w-full table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[34px] px-2">
                <Checkbox
                  checked={
                    filteredModels.length > 0 &&
                    visibleSelectedIds.size === filteredModels.length
                  }
                  onCheckedChange={toggleSelectAll}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead className="max-w-[260px] px-2 md:max-w-[320px]">
                Model
              </TableHead>
              <TableHead className="hidden w-[120px] 2xl:table-cell">
                Provider
              </TableHead>
              <TableHead className="w-[90px] px-2">Type</TableHead>
              <TableHead className="w-[92px] px-2">Capabilities</TableHead>
              <TableHead className="w-[68px] px-2">Context</TableHead>
              <TableHead className="w-[104px] px-2 text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredModels.map((model) => (
              <ModelTableRow
                key={model.id}
                model={model}
                providerName={providerNameById[model.providerId] ?? "Unknown"}
                isSelected={visibleSelectedIds.has(model.id)}
                isBusy={busyModelId === model.id}
                onToggleSelect={toggleSelectOne}
                onToggleEnabled={handleToggleEnabled}
                onDelete={setModelToDelete}
              />
            ))}

            {filteredModels.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="text-muted-foreground py-8 text-center text-sm"
                >
                  No models found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <ModelTableModals
        modelToDelete={modelToDelete}
        onCloseDeleteModel={() => setModelToDelete(null)}
        isModelDeleteLoading={busyModelId === modelToDelete?.id}
        onConfirmDeleteModel={async () => {
          if (!modelToDelete) return;
          await runModelAction(modelToDelete.id, async () => {
            const res = await deleteModel(modelToDelete.id);
            if (!res.ok) throw new Error(res.error.message);
            toast.success("Model deleted");
            setModelToDelete(null);
          });
        }}
        isBulkDeleteConfirmOpen={isBulkDeleteConfirmOpen}
        onCloseBulkDelete={() => setIsBulkDeleteConfirmOpen(false)}
        selectedCount={visibleSelectedIds.size}
        isBulkDeleteLoading={busyModelId === "bulk"}
        onConfirmBulkDelete={executeBulkDelete}
      />
    </div>
  );
}
