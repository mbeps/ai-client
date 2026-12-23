"use client";

import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { deleteModel } from "@/actions/models/delete-model";
import { updateModels } from "@/actions/models/update-model";
import { getLogger } from "@/lib/logger";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { AiModelRow } from "@/types/provider/ai-model-row";

const log = getLogger(["app", "settings", "model-table"]);

const MODEL_BULK_ACTION_CHUNK_SIZE = 1000;

const MODEL_TYPE_FILTERS = ["all", "chat", "embedding", "both"] as const;
const MODEL_STATUS_FILTERS = ["all", "enabled", "disabled"] as const;

/**
 * Custom hook that provides use model table filters functionality.
 *
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useModelTableFilters() {
  const [filters, setFilters] = useQueryStates(
    {
      mq: parseAsString.withDefault(""),
      provider: parseAsString.withDefault("all"),
      status: parseAsStringLiteral(MODEL_STATUS_FILTERS).withDefault("all"),
      type: parseAsStringLiteral(MODEL_TYPE_FILTERS).withDefault("all"),
    },
    {
      shallow: true,
      history: "replace",
    },
  );

  const setSearch = useCallback(
    (mq: string) => setFilters({ mq }),
    [setFilters],
  );
  const setProviderFilter = useCallback(
    (provider: string) => setFilters({ provider }),
    [setFilters],
  );
  const setStatusFilter = useCallback(
    (status: string) => {
      if (
        MODEL_STATUS_FILTERS.includes(
          status as (typeof MODEL_STATUS_FILTERS)[number],
        )
      ) {
        setFilters({
          status: status as (typeof MODEL_STATUS_FILTERS)[number],
        });
      }
    },
    [setFilters],
  );
  const setTypeFilter = useCallback(
    (type: (typeof MODEL_TYPE_FILTERS)[number]) => setFilters({ type }),
    [setFilters],
  );

  return {
    search: filters.mq,
    setSearch,
    providerFilter: filters.provider,
    setProviderFilter,
    statusFilter: filters.status,
    setStatusFilter,
    typeFilter: filters.type,
    setTypeFilter,
  };
}

/**
 * Custom hook that provides use model table modals functionality.
 *
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useModelTableModals() {
  const [modelToDelete, setModelToDelete] = useState<AiModelRow | null>(null);
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);

  return {
    modelToDelete,
    setModelToDelete,
    isBulkDeleteConfirmOpen,
    setIsBulkDeleteConfirmOpen,
  };
}

/**
 * Custom hook that provides use model table actions functionality.
 *
 * @param onRefresh - The on refresh parameter.
 * @param selectedIds - The selected ids parameter.
 * @param setSelectedIds - The set selected ids parameter.
 * @param setIsBulkDeleteConfirmOpen - The set is bulk delete confirm open parameter.
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
export function useModelTableActions(
  onRefresh: () => Promise<void>,
  selectedIds: Set<string>,
  setSelectedIds: (ids: Set<string>) => void,
  setIsBulkDeleteConfirmOpen: (open: boolean) => void,
) {
  const [busyModelId, setBusyModelId] = useState<string | null>(null);

  // Read the latest refresh callback via a ref so `runModelAction` keeps a
  // stable identity and memoized table rows are not re-rendered needlessly.
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const runModelAction = useCallback(
    async (modelId: string, action: () => Promise<unknown>): Promise<void> => {
      setBusyModelId(modelId);
      try {
        const res = await action();
        if (res && typeof res === "object" && "ok" in res && !res.ok) {
          toast.error(
            (res as { error?: { message?: string } }).error?.message ||
              "Model action failed",
          );
          return;
        }
        invalidateProviderRegistryCache(undefined, { silent: true });
        await onRefreshRef.current();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Model action failed",
        );
      } finally {
        setBusyModelId(null);
      }
    },
    [],
  );

  const handleBulkAction = async (action: "enable" | "disable" | "delete") => {
    const targetIds = Array.from(selectedIds);
    if (targetIds.length === 0) return;

    if (action === "delete") {
      setIsBulkDeleteConfirmOpen(true);
      return;
    }

    setBusyModelId("bulk");
    try {
      await toast.promise(
        (async () => {
          for (
            let i = 0;
            i < targetIds.length;
            i += MODEL_BULK_ACTION_CHUNK_SIZE
          ) {
            const chunk = targetIds.slice(i, i + MODEL_BULK_ACTION_CHUNK_SIZE);
            const res = await updateModels(chunk, {
              isEnabled: action === "enable",
            });
            if (!res.ok) throw new Error(res.error.message);
          }
          invalidateProviderRegistryCache(undefined, { silent: true });
          await onRefresh();
          setSelectedIds(new Set());
        })(),
        {
          loading: `${action === "enable" ? "Enabling" : "Disabling"} ${targetIds.length} models...`,
          success: `Successfully ${action === "enable" ? "enabled" : "disabled"} ${targetIds.length} models`,
          error: `Failed to ${action} some models`,
        },
      );
    } catch (error) {
      log.error("Bulk action failed", { error });
    } finally {
      setBusyModelId(null);
    }
  };

  const executeBulkDelete = async () => {
    const targetIds = Array.from(selectedIds);
    if (targetIds.length === 0) return;

    setBusyModelId("bulk");
    try {
      await toast.promise(
        (async () => {
          for (
            let i = 0;
            i < targetIds.length;
            i += MODEL_BULK_ACTION_CHUNK_SIZE
          ) {
            const chunk = targetIds.slice(i, i + MODEL_BULK_ACTION_CHUNK_SIZE);
            const res = await deleteModel(chunk);
            if (!res.ok) throw new Error(res.error.message);
          }
          invalidateProviderRegistryCache(undefined, { silent: true });
          await onRefresh();
          setSelectedIds(new Set());
          setIsBulkDeleteConfirmOpen(false);
        })(),
        {
          loading: `Deleting ${targetIds.length} models...`,
          success: `Successfully deleted ${targetIds.length} models`,
          error: `Failed to delete some models`,
        },
      );
    } catch (error) {
      log.error("Bulk delete failed", { error });
    } finally {
      setBusyModelId(null);
    }
  };

  return {
    busyModelId,
    setBusyModelId,
    runModelAction,
    handleBulkAction,
    executeBulkDelete,
  };
}
