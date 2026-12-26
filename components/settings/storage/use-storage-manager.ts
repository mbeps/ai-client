"use client";

import { useRouter } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { deleteAgent } from "@/actions/agents/delete-agent";
import { deleteChat } from "@/actions/chats/delete-chat";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { deleteProject } from "@/actions/projects/delete-project";
import { cleanupStorage } from "@/actions/settings/cleanup-storage";
import { deleteStorageItems } from "@/actions/settings/delete-storage-items";
import { getStorageItemUrl } from "@/actions/settings/get-storage-item-url";
import { getStorageSummary } from "@/actions/settings/get-storage-summary";
import { listStorageEntities } from "@/actions/settings/list-storage-entities";
import { listStorageItems } from "@/actions/settings/list-storage-items";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { KB_CONFIG } from "@/config/knowledgebase";
import { useAppStore } from "@/lib/store/use-app-store";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type {
  StorageTab,
  UseStorageManagerOptions,
} from "@/types/components/settings/storage/use-storage-manager";
import type { StorageItemRef } from "@/types/schemas/settings/storage";
import type {
  StorageEntityItem,
  StorageEntityListResult,
  StorageEntityType,
  StorageFileCategory,
  StorageItem,
  StorageListResult,
  StorageSort,
  StorageSource,
  StorageSummary,
} from "@/types/settings/storage-stats";

const PAGE_SIZE = 25;
/**
 * Available tab identifiers in the storage management view.
 */
export const STORAGE_TABS = ["files", "spaces"] as const;

/**
 * Splits an array into consecutive subarrays of at most `size` elements.
 */
function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Aggregated result counts and deleted IDs returned by batched storage entity deletions.
 */
interface EntityDeleteOutcome {
  succeededKeys: Set<string>;
  deletedCount: number;
  failedCount: number;
  freedBytes: number;
  deletedChatIds: string[];
  deletedAgentIds: string[];
  hasDeletedProject: boolean;
  hasDeletedWorkflow: boolean;
  hasDeletedKnowledgebase: boolean;
}

/**
 * Executes bulk entity deletions in bounded batches grouped by entity type.
 */
async function runBatchedEntityDeletes(
  items: StorageEntityItem[],
): Promise<EntityDeleteOutcome> {
  const outcome: EntityDeleteOutcome = {
    succeededKeys: new Set(),
    deletedCount: 0,
    failedCount: 0,
    freedBytes: 0,
    deletedChatIds: [],
    deletedAgentIds: [],
    hasDeletedProject: false,
    hasDeletedWorkflow: false,
    hasDeletedKnowledgebase: false,
  };

  const recordBatch = (
    group: StorageEntityItem[],
    ok: boolean,
    extra?: () => void,
  ) => {
    if (ok) {
      for (const item of group) {
        outcome.succeededKeys.add(`${item.type}:${item.id}`);
        outcome.deletedCount += 1;
        if (item.deletesFiles) outcome.freedBytes += item.bytes;
      }
      extra?.();
    } else {
      outcome.failedCount += group.length;
    }
  };

  const byType = {
    chat: items.filter((i) => i.type === "chat"),
    project: items.filter((i) => i.type === "project"),
    workflow: items.filter((i) => i.type === "workflow"),
    knowledgebase: items.filter((i) => i.type === "knowledgebase"),
    agent: items.filter((i) => i.type === "agent"),
  };

  const tasks: Promise<void>[] = [];

  if (byType.agent.length > 0) {
    const ids = byType.agent.map((i) => i.id);
    tasks.push(
      deleteAgent(ids).then(
        (res) =>
          recordBatch(byType.agent, res.ok, () => {
            outcome.deletedAgentIds.push(...ids);
          }),
        () => recordBatch(byType.agent, false),
      ),
    );
  }

  if (byType.project.length > 0) {
    const ids = byType.project.map((i) => i.id);
    tasks.push(
      deleteProject(ids).then(
        (res) =>
          recordBatch(byType.project, res.ok, () => {
            outcome.hasDeletedProject = true;
          }),
        () => recordBatch(byType.project, false),
      ),
    );
  }

  if (byType.knowledgebase.length > 0) {
    for (const chunk of chunkArray(
      byType.knowledgebase,
      KB_CONFIG.MAX_DELETE_BATCH_SIZE,
    )) {
      const ids = chunk.map((i) => i.id);
      tasks.push(
        deleteKnowledgebase(ids).then(
          (res) =>
            recordBatch(chunk, res.ok, () => {
              outcome.hasDeletedKnowledgebase = true;
            }),
          () => recordBatch(chunk, false),
        ),
      );
    }
  }

  for (const chatItem of byType.chat) {
    tasks.push(
      deleteChat(chatItem.id).then(
        (res) =>
          recordBatch([chatItem], res.ok, () => {
            outcome.deletedChatIds.push(chatItem.id);
          }),
        () => recordBatch([chatItem], false),
      ),
    );
  }

  for (const wfItem of byType.workflow) {
    tasks.push(
      deleteWorkflow(wfItem.id).then(
        (res) =>
          recordBatch([wfItem], res.ok, () => {
            outcome.hasDeletedWorkflow = true;
          }),
        () => recordBatch([wfItem], false),
      ),
    );
  }

  await Promise.allSettled(tasks);
  return outcome;
}

/**
 * Removes successfully deleted entities from the corresponding client-side stores.
 */
function syncStoreAfterEntityDeletes(outcome: EntityDeleteOutcome) {
  const store = useAppStore.getState();

  if (outcome.deletedChatIds.length > 0) {
    const deletedSet = new Set(outcome.deletedChatIds);
    useAppStore.setState((state) => {
      let changed = false;
      const nextChats = { ...state.chats };
      for (const id of deletedSet) {
        if (id in nextChats) {
          delete nextChats[id];
          changed = true;
        }
      }
      return changed ? { chats: nextChats } : state;
    });
  }

  for (const agentId of outcome.deletedAgentIds) {
    store.deleteAgent(agentId);
  }
  if (outcome.hasDeletedProject) {
    void store.loadProjects();
  }
  if (outcome.hasDeletedWorkflow) {
    void store.loadWorkflows();
  }
  if (outcome.hasDeletedKnowledgebase) {
    void store.loadKnowledgebases();
  }
}

/**
 * State and async orchestration hook for `/settings/storage`.
 * Guards list/entity fetches with monotonic request IDs, prevents duplicate
 * fetches on debounced search and cleanup, batches entity deletions, and
 * syncs `useAppStore` after entity removals.
 */
export function useStorageManager({
  initialSummary,
  initialList,
  initialEntities,
}: UseStorageManagerOptions) {
  const router = useRouter();
  const [summary, setSummary] = useState<StorageSummary>(initialSummary);
  const prevIsFullRef = useRef<boolean>(initialSummary.quota.isFull);
  const [list, setList] = useState<StorageListResult>(initialList);
  const [entities, setEntities] =
    useState<StorageEntityListResult>(initialEntities);
  const [activeTab, setActiveTabQuery] = useQueryState(
    "tab",
    parseAsStringLiteral(STORAGE_TABS).withDefault("files"),
  );

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [source, setSource] = useState<StorageSource | "all">("all");
  const [category, setCategory] = useState<StorageFileCategory | "all">("all");
  const [sort, setSort] = useState<StorageSort>("size_desc");
  const [page, setPage] = useState(1);

  const [entitySearch, setEntitySearch] = useState("");
  const [debouncedEntitySearch, setDebouncedEntitySearch] = useState("");
  const [entityType, setEntityType] = useState<StorageEntityType | "all">(
    "all",
  );
  const [entitySort, setEntitySort] = useState<StorageSort>("size_desc");
  const [entityPage, setEntityPage] = useState(1);

  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingEntities, setIsLoadingEntities] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeletingEntities, setIsDeletingEntities] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const didMountListRef = useRef(false);
  const didMountEntitiesRef = useRef(false);
  const skipNextListEffectRef = useRef(false);
  const skipNextEntitiesEffectRef = useRef(false);
  const listReqIdRef = useRef(0);
  const entityReqIdRef = useRef(0);
  const listDirtyRef = useRef(false);
  const entitiesDirtyRef = useRef(false);

  // Debounce search inputs and reset page inside the timer callback to avoid double fetches.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch((prev) => {
        if (prev !== search) setPage(1);
        return search;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedEntitySearch((prev) => {
        if (prev !== entitySearch) setEntityPage(1);
        return entitySearch;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [entitySearch]);

  const fetchList = useCallback(
    async (targetPage = page) => {
      const reqId = ++listReqIdRef.current;
      setIsLoadingList(true);
      try {
        const res = await listStorageItems({
          search: debouncedSearch || undefined,
          source,
          category,
          sort,
          page: targetPage,
          pageSize: PAGE_SIZE,
        });
        if (reqId !== listReqIdRef.current) return;
        if (!res.ok) {
          toast.error(res.error.message || "Failed to load files");
          return;
        }
        if (res.value.items.length === 0 && targetPage > 1) {
          const prevPage = targetPage - 1;
          skipNextListEffectRef.current = true;
          setPage(prevPage);
          const fallbackRes = await listStorageItems({
            search: debouncedSearch || undefined,
            source,
            category,
            sort,
            page: prevPage,
            pageSize: PAGE_SIZE,
          });
          if (reqId !== listReqIdRef.current) return;
          if (fallbackRes.ok) setList(fallbackRes.value);
          return;
        }
        listDirtyRef.current = false;
        setList(res.value);
      } finally {
        if (reqId === listReqIdRef.current) setIsLoadingList(false);
      }
    },
    [category, debouncedSearch, page, sort, source],
  );

  const fetchEntities = useCallback(
    async (targetPage = entityPage) => {
      const reqId = ++entityReqIdRef.current;
      setIsLoadingEntities(true);
      try {
        const res = await listStorageEntities({
          search: debouncedEntitySearch || undefined,
          type: entityType,
          sort: entitySort,
          page: targetPage,
          pageSize: PAGE_SIZE,
        });
        if (reqId !== entityReqIdRef.current) return;
        if (!res.ok) {
          toast.error(res.error.message || "Failed to load chats and spaces");
          return;
        }
        if (res.value.items.length === 0 && targetPage > 1) {
          const prevPage = targetPage - 1;
          skipNextEntitiesEffectRef.current = true;
          setEntityPage(prevPage);
          const fallbackRes = await listStorageEntities({
            search: debouncedEntitySearch || undefined,
            type: entityType,
            sort: entitySort,
            page: prevPage,
            pageSize: PAGE_SIZE,
          });
          if (reqId !== entityReqIdRef.current) return;
          if (fallbackRes.ok) setEntities(fallbackRes.value);
          return;
        }
        entitiesDirtyRef.current = false;
        setEntities(res.value);
      } finally {
        if (reqId === entityReqIdRef.current) setIsLoadingEntities(false);
      }
    },
    [debouncedEntitySearch, entityPage, entitySort, entityType],
  );

  const refreshSummary = useCallback(async () => {
    const summaryRes = await getStorageSummary();
    if (summaryRes.ok) {
      const nextIsFull = summaryRes.value.quota.isFull;
      setSummary(summaryRes.value);
      if (prevIsFullRef.current !== nextIsFull) {
        prevIsFullRef.current = nextIsFull;
        router.refresh();
      }
    } else {
      toast.error(
        summaryRes.error.message || "Failed to refresh storage summary",
      );
    }
  }, [router]);

  const refreshAll = useCallback(
    async (targetPage = page, targetEntityPage = entityPage) => {
      setIsRefreshing(true);
      try {
        await Promise.all([
          refreshSummary(),
          fetchList(targetPage),
          fetchEntities(targetEntityPage),
        ]);
      } finally {
        setIsRefreshing(false);
      }
    },
    [entityPage, fetchEntities, fetchList, page, refreshSummary],
  );

  useEffect(() => {
    if (!didMountListRef.current) {
      didMountListRef.current = true;
      return;
    }
    if (skipNextListEffectRef.current) {
      skipNextListEffectRef.current = false;
      return;
    }
    void fetchList(page);
  }, [fetchList, page]);

  useEffect(() => {
    if (!didMountEntitiesRef.current) {
      didMountEntitiesRef.current = true;
      return;
    }
    if (skipNextEntitiesEffectRef.current) {
      skipNextEntitiesEffectRef.current = false;
      return;
    }
    void fetchEntities(entityPage);
  }, [entityPage, fetchEntities]);

  const setActiveTab = useCallback(
    (next: StorageTab) => {
      void setActiveTabQuery(next);
      if (next === "files" && listDirtyRef.current) {
        void fetchList(page);
      } else if (next === "spaces" && entitiesDirtyRef.current) {
        void fetchEntities(entityPage);
      }
    },
    [entityPage, fetchEntities, fetchList, page, setActiveTabQuery],
  );

  const handleSourceChange = useCallback((next: StorageSource | "all") => {
    setSource(next);
    setPage(1);
  }, []);

  const handleCategoryChange = useCallback(
    (next: StorageFileCategory | "all") => {
      setCategory(next);
      setPage(1);
    },
    [],
  );

  const handleSortChange = useCallback((next: StorageSort) => {
    setSort(next);
    setPage(1);
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearch("");
    setDebouncedSearch("");
    setSource("all");
    setCategory("all");
    setPage(1);
  }, []);

  const handleEntityTypeChange = useCallback(
    (next: StorageEntityType | "all") => {
      setEntityType(next);
      setEntityPage(1);
    },
    [],
  );

  const handleEntitySortChange = useCallback((next: StorageSort) => {
    setEntitySort(next);
    setEntityPage(1);
  }, []);

  const handleClearEntityFilters = useCallback(() => {
    setEntitySearch("");
    setDebouncedEntitySearch("");
    setEntityType("all");
    setEntityPage(1);
  }, []);

  const handleDownload = useCallback(async (item: StorageItem) => {
    const key = `${item.kind}:${item.id}`;
    setDownloadingKey(key);
    try {
      const res = await getStorageItemUrl({ id: item.id, kind: item.kind });
      if (!res.ok) {
        toast.error(res.error.message || "Unable to generate download link");
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = res.value.url;
      anchor.download = res.value.name;
      anchor.rel = "noopener noreferrer";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      setDownloadingKey(null);
    }
  }, []);

  const handleDelete = useCallback(
    async (items: StorageItemRef[]): Promise<boolean> => {
      setIsDeleting(true);
      try {
        const res = await deleteStorageItems({ items });
        if (!res.ok) {
          toast.error(res.error.message || "Failed to delete selected files");
          return false;
        }
        toast.success(
          `Deleted ${res.value.deletedCount} ${res.value.deletedCount === 1 ? "file" : "files"} (${formatStorageTotal(res.value.freedBytes)} freed)`,
        );
        entitiesDirtyRef.current = true;
        await Promise.all([refreshSummary(), fetchList(page)]);
        return true;
      } finally {
        setIsDeleting(false);
      }
    },
    [fetchList, page, refreshSummary],
  );

  const handleCleanup = useCallback(
    async (target: "stale_unlinked" | "failed_kb_docs") => {
      setIsCleaning(true);
      try {
        const res = await cleanupStorage({ target });
        if (!res.ok) {
          toast.error(res.error.message || "Cleanup failed");
          return;
        }
        toast.success(
          res.value.deletedCount > 0
            ? `Cleaned up ${res.value.deletedCount} ${res.value.deletedCount === 1 ? "item" : "items"} (${formatStorageTotal(res.value.freedBytes)} freed)`
            : "Nothing needed cleanup",
        );
        entitiesDirtyRef.current = true;
        if (page !== 1) {
          skipNextListEffectRef.current = true;
          setPage(1);
        }
        await Promise.all([refreshSummary(), fetchList(1)]);
      } finally {
        setIsCleaning(false);
      }
    },
    [fetchList, page, refreshSummary],
  );

  const handleDeleteEntities = useCallback(
    async (items: StorageEntityItem[]): Promise<Set<string>> => {
      setIsDeletingEntities(true);
      try {
        const outcome = await runBatchedEntityDeletes(items);
        if (outcome.deletedCount > 0) {
          syncStoreAfterEntityDeletes(outcome);
          toast.success(
            outcome.freedBytes > 0
              ? `Deleted ${outcome.deletedCount} ${outcome.deletedCount === 1 ? "item" : "items"} (${formatStorageTotal(outcome.freedBytes)} freed)`
              : `Deleted ${outcome.deletedCount} ${outcome.deletedCount === 1 ? "item" : "items"}`,
          );
        }
        if (outcome.failedCount > 0) {
          toast.error(
            `Failed to delete ${outcome.failedCount} ${outcome.failedCount === 1 ? "item" : "items"}`,
          );
        }
        listDirtyRef.current = true;
        await Promise.all([refreshSummary(), fetchEntities(entityPage)]);
        return outcome.succeededKeys;
      } finally {
        setIsDeletingEntities(false);
      }
    },
    [entityPage, fetchEntities, refreshSummary],
  );

  return {
    summary,
    list,
    entities,
    activeTab,
    setActiveTab,
    search,
    source,
    category,
    sort,
    page,
    setPage,
    entitySearch,
    entityType,
    entitySort,
    entityPage,
    setEntityPage,
    isLoadingList,
    isLoadingEntities,
    isRefreshing,
    isDeleting,
    isDeletingEntities,
    isCleaning,
    downloadingKey,
    refreshAll,
    handleSearchChange: setSearch,
    handleSourceChange,
    handleCategoryChange,
    handleSortChange,
    handleClearFilters,
    handleEntitySearchChange: setEntitySearch,
    handleEntityTypeChange,
    handleEntitySortChange,
    handleClearEntityFilters,
    handleDownload,
    handleDelete,
    handleCleanup,
    handleDeleteEntities,
  };
}
