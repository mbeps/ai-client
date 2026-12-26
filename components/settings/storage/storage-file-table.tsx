"use client";

import { formatDistanceToNow } from "date-fns";
import { Download, Loader2, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  StorageSelectionToolbar,
  StorageTableEmptyState,
  StorageTablePagination,
  useTableSelection,
} from "@/components/settings/storage/storage-table-chrome";
import {
  STORAGE_CATEGORY_META,
  STORAGE_CATEGORY_ORDER,
  STORAGE_SOURCE_META,
  STORAGE_SOURCE_ORDER,
} from "@/components/settings/storage/storage-visuals";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type { StorageItemRef } from "@/types/schemas/settings/storage";
import type {
  StorageFileCategory,
  StorageItem,
  StorageListResult,
  StorageSort,
  StorageSource,
} from "@/types/settings/storage-stats";

/**
 * Props for {@link StorageFileTable}.
 */
interface StorageFileTableProps {
  result: StorageListResult;
  search: string;
  source: StorageSource | "all";
  category: StorageFileCategory | "all";
  sort: StorageSort;
  isLoading: boolean;
  isDeleting: boolean;
  downloadingKey: string | null;
  onSearchChange: (value: string) => void;
  onSourceChange: (value: StorageSource | "all") => void;
  onCategoryChange: (value: StorageFileCategory | "all") => void;
  onSortChange: (value: StorageSort) => void;
  onPageChange: (page: number) => void;
  onClearFilters: () => void;
  onDownload: (item: StorageItem) => Promise<void>;
  onDelete: (items: StorageItemRef[]) => Promise<boolean>;
}

/**
 * Returns a composite selection key uniquely identifying a storage file row.
 */
function getItemKey(item: Pick<StorageItem, "kind" | "id">): string {
  return `${item.kind}:${item.id}`;
}

/**
 * Returns the route URL to the parent resource owning a storage file, or `null` if unlinked.
 */
function getParentHref(item: StorageItem): string | null {
  if (!item.parentId) return null;
  if (item.source === "kb") return ROUTES.KNOWLEDGEBASES.detail(item.parentId);
  if (item.source === "chat") return ROUTES.CHATS.detail(item.parentId);
  return null;
}

/**
 * Builds the confirmation dialog description for deleting selected storage files.
 */
function buildFileConfirmDescription(
  confirmItems: StorageItem[] | null,
  confirmBytes: number,
): string {
  if (!confirmItems || confirmItems.length === 0) return "";
  if (confirmItems.length > 1) {
    return `This permanently deletes ${confirmItems.length} selected files (${formatStorageTotal(confirmBytes)}). Knowledge base vectors and unreferenced stored objects will also be removed.`;
  }
  return `This permanently deletes "${confirmItems[0].name}" (${formatStorageTotal(confirmBytes)}).`;
}

/**
 * Filterable, sortable, paginated file manager table for user-owned attachments
 * and knowledge base documents with single and bulk deletion.
 */
export function StorageFileTable({
  result,
  search,
  source,
  category,
  sort,
  isLoading,
  isDeleting,
  downloadingKey,
  onSearchChange,
  onSourceChange,
  onCategoryChange,
  onSortChange,
  onPageChange,
  onClearFilters,
  onDownload,
  onDelete,
}: StorageFileTableProps) {
  const [confirmItems, setConfirmItems] = useState<StorageItem[] | null>(null);
  const resetKey = `${search}|${source}|${category}|${sort}|${result.page}`;
  const selection = useTableSelection(result.items, getItemKey, resetKey);

  const selectedBytes = selection.selectedVisible.reduce(
    (sum, item) => sum + item.size,
    0,
  );
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const hasFilters =
    search.trim().length > 0 || source !== "all" || category !== "all";
  const confirmBytes =
    confirmItems?.reduce((sum, item) => sum + item.size, 0) ?? 0;

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base leading-tight">
              Browse & Manage Files
            </CardTitle>
            <CardDescription className="tabular-nums">
              {result.total} matching {result.total === 1 ? "file" : "files"}
            </CardDescription>
          </div>

          <StorageSelectionToolbar
            hasItems={result.items.length > 0}
            allVisibleSelected={selection.allVisibleSelected}
            selectedCount={selection.selectedVisible.length}
            isDeleting={isDeleting}
            deleteLabel={`Delete (${formatStorageTotal(selectedBytes)})`}
            onToggleAll={selection.toggleAllVisible}
            onDeleteSelected={() => setConfirmItems(selection.selectedVisible)}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search filenames..."
              aria-label="Search files"
              className="pl-8"
            />
          </div>

          <Select
            value={source}
            onValueChange={(v) => onSourceChange(v as StorageSource | "all")}
          >
            <SelectTrigger aria-label="Filter by source" className="w-full">
              <SelectValue placeholder="All sources" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sources</SelectItem>
              {STORAGE_SOURCE_ORDER.map((s) => (
                <SelectItem key={s} value={s}>
                  {STORAGE_SOURCE_META[s].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={category}
            onValueChange={(v) =>
              onCategoryChange(v as StorageFileCategory | "all")
            }
          >
            <SelectTrigger aria-label="Filter by file type" className="w-full">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All file types</SelectItem>
              {STORAGE_CATEGORY_ORDER.map((c) => (
                <SelectItem key={c} value={c}>
                  {STORAGE_CATEGORY_META[c].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={sort}
            onValueChange={(v) => onSortChange(v as StorageSort)}
          >
            <SelectTrigger aria-label="Sort files" className="w-full">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="size_desc">Largest first</SelectItem>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="name_asc">Name (A–Z)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        {result.items.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={selection.allVisibleSelected}
                      onCheckedChange={selection.toggleAllVisible}
                      aria-label="Select all files on this page"
                    />
                  </TableHead>
                  <TableHead>File</TableHead>
                  <TableHead className="hidden md:table-cell">Source</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead className="hidden sm:table-cell">Added</TableHead>
                  <TableHead className="w-24 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={cn(isLoading && "opacity-60")}>
                {result.items.map((item) => (
                  <StorageFileRow
                    key={getItemKey(item)}
                    item={item}
                    isSelected={selection.selectedKeys.has(getItemKey(item))}
                    isDeleting={isDeleting}
                    isDownloading={downloadingKey === getItemKey(item)}
                    onToggle={() => selection.toggleRow(item)}
                    onDownload={() => void onDownload(item)}
                    onRequestDelete={() => setConfirmItems([item])}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <StorageTableEmptyState
            hasFilters={hasFilters}
            filteredTitle="No matching files"
            filteredDescription="Try clearing your search or choosing a different filter."
            emptyTitle="No files stored yet"
            emptyDescription="Files you upload to chats, workflows, and knowledge bases will show up here."
            onClearFilters={onClearFilters}
          />
        )}

        <StorageTablePagination
          page={result.page}
          totalPages={totalPages}
          isLoading={isLoading}
          onPageChange={onPageChange}
        />
      </CardContent>

      <DeleteConfirmDialog
        isOpen={confirmItems !== null}
        onClose={() => setConfirmItems(null)}
        onConfirm={async () => {
          if (!confirmItems || confirmItems.length === 0) return;
          const refs = confirmItems.map((i) => ({ id: i.id, kind: i.kind }));
          const succeeded = await onDelete(refs);
          if (succeeded) {
            selection.removeKeys(confirmItems.map(getItemKey));
          }
        }}
        loading={isDeleting}
        title={
          confirmItems && confirmItems.length > 1
            ? `Delete ${confirmItems.length} files?`
            : "Delete file?"
        }
        description={buildFileConfirmDescription(confirmItems, confirmBytes)}
      />
    </Card>
  );
}

/**
 * Props for {@link StorageFileRow}.
 */
interface StorageFileRowProps {
  item: StorageItem;
  isSelected: boolean;
  isDeleting: boolean;
  isDownloading: boolean;
  onToggle: () => void;
  onDownload: () => void;
  onRequestDelete: () => void;
}

/**
 * Renders a single selectable row in the storage files table.
 */
function StorageFileRow({
  item,
  isSelected,
  isDeleting,
  isDownloading,
  onToggle,
  onDownload,
  onRequestDelete,
}: StorageFileRowProps) {
  const categoryMeta = STORAGE_CATEGORY_META[item.category];
  const sourceMeta = STORAGE_SOURCE_META[item.source];
  const Icon = categoryMeta.icon;
  const parentHref = getParentHref(item);

  return (
    <TableRow>
      <TableCell>
        <Checkbox
          checked={isSelected}
          onCheckedChange={onToggle}
          aria-label={`Select ${item.name}`}
        />
      </TableCell>
      <TableCell className="max-w-72">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-md",
              categoryMeta.tintClass,
            )}
          >
            <Icon className="size-4" />
          </div>
          <div className="min-w-0">
            <p
              className="truncate text-sm leading-tight font-medium"
              title={item.name}
            >
              {item.name}
            </p>
            <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
              {parentHref && item.parentName ? (
                <Link
                  href={parentHref}
                  className="hover:text-foreground truncate hover:underline"
                >
                  {item.parentName}
                </Link>
              ) : (
                <span>{categoryMeta.label}</span>
              )}
              {item.status === "failed" && (
                <Badge
                  variant="destructive"
                  className="px-1.5 py-0 text-[10px]"
                >
                  Failed
                </Badge>
              )}
              {item.isStale && (
                <Badge
                  variant="secondary"
                  className="bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-700 dark:text-amber-300"
                >
                  Stale
                </Badge>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <Badge variant="outline" className="gap-1.5 font-normal">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full"
            style={{ backgroundColor: sourceMeta.color }}
          />
          {sourceMeta.shortLabel}
        </Badge>
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        {formatStorageTotal(item.size)}
      </TableCell>
      <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap sm:table-cell">
        {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`Download ${item.name}`}
            disabled={isDownloading}
            onClick={onDownload}
          >
            {isDownloading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive size-8"
            aria-label={`Delete ${item.name}`}
            disabled={isDeleting}
            onClick={onRequestDelete}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
