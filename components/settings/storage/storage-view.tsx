"use client";

import { Files, HardDrive, Layers, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StorageCharts } from "@/components/settings/storage/storage-charts";
import { StorageEntityTable } from "@/components/settings/storage/storage-entity-table";
import { StorageFileTable } from "@/components/settings/storage/storage-file-table";
import { StorageInsightsRow } from "@/components/settings/storage/storage-insights-row";
import { StorageOverviewCard } from "@/components/settings/storage/storage-overview-card";
import { useStorageManager } from "@/components/settings/storage/use-storage-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { StorageTab } from "@/types/components/settings/storage/use-storage-manager";
import type {
  StorageEntityListResult,
  StorageListResult,
  StorageSummary,
} from "@/types/settings/storage-stats";

/**
 * Props for {@link StorageView}.
 */
interface StorageViewProps {
  initialSummary: StorageSummary;
  initialList: StorageListResult;
  initialEntities: StorageEntityListResult;
}

/**
 * Interactive storage dashboard, file manager, and workspace entity manager for
 * `/settings/storage`. Delegates state, async guards, and store sync to
 * `useStorageManager`.
 */
export function StorageView(props: StorageViewProps) {
  const manager = useStorageManager(props);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<HardDrive className="size-8" />}
        title="Storage"
        description="See what's taking up space and free up room anytime."
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={manager.isRefreshing}
            onClick={() =>
              void manager.refreshAll(manager.page, manager.entityPage)
            }
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${manager.isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      <StorageOverviewCard
        summary={manager.summary}
        activeSource={manager.source}
        onSelectSource={(next) => {
          manager.handleSourceChange(next);
          manager.setActiveTab("files");
        }}
      />

      <StorageCharts
        summary={manager.summary}
        activeSource={manager.source}
        activeCategory={manager.category}
        onSelectSource={(next) => {
          manager.handleSourceChange(next);
          manager.setActiveTab("files");
        }}
        onSelectCategory={(next) => {
          manager.handleCategoryChange(next);
          manager.setActiveTab("files");
        }}
      />

      <StorageInsightsRow
        summary={manager.summary}
        onCleanup={manager.handleCleanup}
        isCleaning={manager.isCleaning}
      />

      <Tabs
        value={manager.activeTab}
        onValueChange={(v) => manager.setActiveTab(v as StorageTab)}
        className="space-y-4"
      >
        <TabsList className="grid h-auto w-full grid-cols-2 rounded-xl p-1 sm:inline-flex sm:h-9 sm:w-fit sm:rounded-lg sm:p-[3px]">
          <TabsTrigger
            value="files"
            className="flex-col gap-1 rounded-lg px-2 py-2.5 text-xs sm:flex-row sm:gap-1.5 sm:rounded-md sm:px-2 sm:py-1 sm:text-sm"
          >
            <Files className="size-4 sm:size-3.5" />
            <span className="inline-flex items-center gap-1 sm:contents">
              Files
              <Badge
                variant="secondary"
                className="px-1.5 py-0 font-mono text-[10px] tabular-nums sm:ml-0.5"
              >
                {manager.list.total}
              </Badge>
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="spaces"
            className="flex-col gap-1 rounded-lg px-2 py-2.5 text-xs sm:flex-row sm:gap-1.5 sm:rounded-md sm:px-2 sm:py-1 sm:text-sm"
          >
            <Layers className="size-4 sm:size-3.5" />
            <span className="inline-flex items-center gap-1 sm:contents">
              Chats & Spaces
              <Badge
                variant="secondary"
                className="px-1.5 py-0 font-mono text-[10px] tabular-nums sm:ml-0.5"
              >
                {manager.entities.total}
              </Badge>
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="files" className="mt-0">
          <StorageFileTable
            result={manager.list}
            search={manager.search}
            source={manager.source}
            category={manager.category}
            sort={manager.sort}
            isLoading={manager.isLoadingList}
            isDeleting={manager.isDeleting}
            downloadingKey={manager.downloadingKey}
            onSearchChange={manager.handleSearchChange}
            onSourceChange={manager.handleSourceChange}
            onCategoryChange={manager.handleCategoryChange}
            onSortChange={manager.handleSortChange}
            onPageChange={manager.setPage}
            onClearFilters={manager.handleClearFilters}
            onDownload={manager.handleDownload}
            onDelete={manager.handleDelete}
          />
        </TabsContent>

        <TabsContent value="spaces" className="mt-0">
          <StorageEntityTable
            result={manager.entities}
            search={manager.entitySearch}
            entityType={manager.entityType}
            sort={manager.entitySort}
            isLoading={manager.isLoadingEntities}
            isDeleting={manager.isDeletingEntities}
            onSearchChange={manager.handleEntitySearchChange}
            onTypeChange={manager.handleEntityTypeChange}
            onSortChange={manager.handleEntitySortChange}
            onPageChange={manager.setEntityPage}
            onClearFilters={manager.handleClearEntityFilters}
            onDelete={manager.handleDeleteEntities}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
