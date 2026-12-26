"use client";

import { ChevronLeft, ChevronRight, FolderSearch, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Manages row selection state across a table page and automatically clears
 * hidden selections whenever `resetKey` (filters, sort, or page) changes.
 */
export function useTableSelection<T>(
  items: T[],
  getKey: (item: T) => string,
  resetKey: string,
) {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setSelectedKeys(new Set());
    }
  }, [resetKey]);

  const visibleKeys = items.map(getKey);
  const selectedVisible = items.filter((item) =>
    selectedKeys.has(getKey(item)),
  );
  const allVisibleSelected =
    items.length > 0 && selectedVisible.length === items.length;

  function toggleRow(item: T) {
    const key = getKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelectedKeys((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        for (const key of visibleKeys) next.delete(key);
        return next;
      }
      return new Set([...prev, ...visibleKeys]);
    });
  }

  function removeKeys(keysToRemove: Iterable<string>) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const key of keysToRemove) next.delete(key);
      return next;
    });
  }

  return {
    selectedKeys,
    selectedVisible,
    allVisibleSelected,
    toggleRow,
    toggleAllVisible,
    removeKeys,
  };
}

/**
 * Props for {@link StorageSelectionToolbar}.
 */
interface StorageSelectionToolbarProps {
  hasItems: boolean;
  allVisibleSelected: boolean;
  selectedCount: number;
  isDeleting: boolean;
  deleteLabel: string;
  onToggleAll: () => void;
  onDeleteSelected: () => void;
}

/**
 * Bulk-selection action toolbar displayed above storage management tables.
 */
export function StorageSelectionToolbar({
  hasItems,
  allVisibleSelected,
  selectedCount,
  isDeleting,
  deleteLabel,
  onToggleAll,
  onDeleteSelected,
}: StorageSelectionToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {hasItems && (
        <Button type="button" variant="outline" size="sm" onClick={onToggleAll}>
          {allVisibleSelected ? "Deselect All" : "Select All"}
          {selectedCount > 0 && (
            <Badge
              variant="secondary"
              className="ml-1.5 px-1.5 py-0 font-mono text-[10px] tabular-nums"
            >
              {selectedCount}
            </Badge>
          )}
        </Button>
      )}
      {selectedCount > 0 && (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={isDeleting}
          onClick={onDeleteSelected}
        >
          <Trash2 className="mr-1.5 size-3.5" />
          {deleteLabel}
        </Button>
      )}
    </div>
  );
}

/**
 * Props for {@link StorageTableEmptyState}.
 */
interface StorageTableEmptyStateProps {
  hasFilters: boolean;
  filteredTitle: string;
  filteredDescription: string;
  emptyTitle: string;
  emptyDescription: string;
  onClearFilters: () => void;
}

/**
 * Empty state row shown when a storage table has no matching items.
 */
export function StorageTableEmptyState({
  hasFilters,
  filteredTitle,
  filteredDescription,
  emptyTitle,
  emptyDescription,
  onClearFilters,
}: StorageTableEmptyStateProps) {
  return (
    <div className="bg-muted/30 flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-8 text-center">
      <div className="bg-muted flex size-11 items-center justify-center rounded-full">
        <FolderSearch className="text-muted-foreground size-5" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">
          {hasFilters ? filteredTitle : emptyTitle}
        </p>
        <p className="text-muted-foreground max-w-sm text-xs">
          {hasFilters ? filteredDescription : emptyDescription}
        </p>
      </div>
      {hasFilters && (
        <Button variant="outline" size="sm" onClick={onClearFilters}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

/**
 * Props for {@link StorageTablePagination}.
 */
interface StorageTablePaginationProps {
  page: number;
  totalPages: number;
  isLoading: boolean;
  onPageChange: (page: number) => void;
}

/**
 * Pagination footer controls for storage management tables.
 */
export function StorageTablePagination({
  page,
  totalPages,
  isLoading,
  onPageChange,
}: StorageTablePaginationProps) {
  if (totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-between pt-1 text-xs">
      <span className="text-muted-foreground tabular-nums">
        Page {page} of {totalPages}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1 || isLoading}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="mr-1 size-4" />
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages || isLoading}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="ml-1 size-4" />
        </Button>
      </div>
    </div>
  );
}
