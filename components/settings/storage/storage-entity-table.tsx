"use client";

import { formatDistanceToNow } from "date-fns";
import { ExternalLink, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  StorageSelectionToolbar,
  StorageTableEmptyState,
  StorageTablePagination,
  useTableSelection,
} from "@/components/settings/storage/storage-table-chrome";
import {
  STORAGE_ENTITY_META,
  STORAGE_ENTITY_ORDER,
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
import { cn } from "@/lib/utils";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type {
  StorageEntityItem,
  StorageEntityListResult,
  StorageEntityType,
  StorageSort,
} from "@/types/settings/storage-stats";

/**
 * Props for {@link StorageEntityTable}.
 */
interface StorageEntityTableProps {
  result: StorageEntityListResult;
  search: string;
  entityType: StorageEntityType | "all";
  sort: StorageSort;
  isLoading: boolean;
  isDeleting: boolean;
  onSearchChange: (value: string) => void;
  onTypeChange: (value: StorageEntityType | "all") => void;
  onSortChange: (value: StorageSort) => void;
  onPageChange: (page: number) => void;
  onClearFilters: () => void;
  onDelete: (items: StorageEntityItem[]) => Promise<Set<string>>;
}

/**
 * Returns a composite selection key uniquely identifying a storage entity row.
 */
function getEntityKey(item: Pick<StorageEntityItem, "type" | "id">): string {
  return `${item.type}:${item.id}`;
}

/**
 * Builds confirmation dialog title and description copy for deleting selected storage entities.
 */
function buildConfirmCopy(items: StorageEntityItem[]): {
  title: string;
  description: string;
} {
  if (items.length === 1) {
    const item = items[0];
    const meta = STORAGE_ENTITY_META[item.type];
    if (item.deletesFiles) {
      return {
        title: `Delete ${meta.singularLabel}?`,
        description: `This permanently deletes "${item.name}" and its associated data${item.bytes > 0 ? ` (${formatStorageTotal(item.bytes)} of files)` : ""}. This cannot be undone.`,
      };
    }
    return {
      title: `Delete ${meta.singularLabel}?`,
      description: `This removes "${item.name}" and unbinds its linked items. Your chats and uploaded files are kept.`,
    };
  }

  const destructive = items.filter((i) => i.deletesFiles);
  const unbindOnly = items.filter((i) => !i.deletesFiles);
  const freedBytes = destructive.reduce((sum, i) => sum + i.bytes, 0);

  const parts: string[] = [];
  if (destructive.length > 0) {
    parts.push(
      `permanently deletes ${destructive.length} ${destructive.length === 1 ? "item" : "items"} with their files (${formatStorageTotal(freedBytes)})`,
    );
  }
  if (unbindOnly.length > 0) {
    parts.push(
      `removes ${unbindOnly.length} ${unbindOnly.length === 1 ? "project or agent" : "projects/agents"} while keeping linked chats and files`,
    );
  }

  return {
    title: `Delete ${items.length} selected items?`,
    description: `This ${parts.join(" and ")}.`,
  };
}

/**
 * Filterable, sortable, paginated table for managing entire chats, projects,
 * workflows, knowledge bases, and custom agents by storage usage.
 */
export function StorageEntityTable({
  result,
  search,
  entityType,
  sort,
  isLoading,
  isDeleting,
  onSearchChange,
  onTypeChange,
  onSortChange,
  onPageChange,
  onClearFilters,
  onDelete,
}: StorageEntityTableProps) {
  const [confirmItems, setConfirmItems] = useState<StorageEntityItem[] | null>(
    null,
  );
  const resetKey = `${search}|${entityType}|${sort}|${result.page}`;
  const selection = useTableSelection(result.items, getEntityKey, resetKey);

  const selectedFreedBytes = selection.selectedVisible
    .filter((i) => i.deletesFiles)
    .reduce((sum, i) => sum + i.bytes, 0);
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const hasFilters = search.trim().length > 0 || entityType !== "all";
  const confirmCopy =
    confirmItems && confirmItems.length > 0
      ? buildConfirmCopy(confirmItems)
      : { title: "", description: "" };
  const deleteLabel = `Delete (${selection.selectedVisible.length}${selectedFreedBytes > 0 ? ` · ${formatStorageTotal(selectedFreedBytes)}` : ""})`;

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base leading-tight">
              Manage Chats & Spaces
            </CardTitle>
            <CardDescription className="tabular-nums">
              {result.total} matching {result.total === 1 ? "item" : "items"} ·
              Remove entire chats, workflows, knowledge bases, projects, or
              agents
            </CardDescription>
          </div>

          <StorageSelectionToolbar
            hasItems={result.items.length > 0}
            allVisibleSelected={selection.allVisibleSelected}
            selectedCount={selection.selectedVisible.length}
            isDeleting={isDeleting}
            deleteLabel={deleteLabel}
            onToggleAll={selection.toggleAllVisible}
            onDeleteSelected={() => setConfirmItems(selection.selectedVisible)}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3">
          <div className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search chats, projects, workflows..."
              aria-label="Search chats and spaces"
              className="pl-8"
            />
          </div>

          <Select
            value={entityType}
            onValueChange={(v) => onTypeChange(v as StorageEntityType | "all")}
          >
            <SelectTrigger aria-label="Filter by space type" className="w-full">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {STORAGE_ENTITY_ORDER.map((t) => (
                <SelectItem key={t} value={t}>
                  {STORAGE_ENTITY_META[t].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={sort}
            onValueChange={(v) => onSortChange(v as StorageSort)}
          >
            <SelectTrigger aria-label="Sort spaces" className="w-full">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="size_desc">Largest first</SelectItem>
              <SelectItem value="newest">Recently updated</SelectItem>
              <SelectItem value="oldest">Oldest updated</SelectItem>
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
                      aria-label="Select all items on this page"
                    />
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">Type</TableHead>
                  <TableHead className="text-right">Storage</TableHead>
                  <TableHead className="hidden sm:table-cell">
                    Updated
                  </TableHead>
                  <TableHead className="w-24 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={cn(isLoading && "opacity-60")}>
                {result.items.map((item) => (
                  <StorageEntityRow
                    key={getEntityKey(item)}
                    item={item}
                    isSelected={selection.selectedKeys.has(getEntityKey(item))}
                    isDeleting={isDeleting}
                    onToggle={() => selection.toggleRow(item)}
                    onRequestDelete={() => setConfirmItems([item])}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <StorageTableEmptyState
            hasFilters={hasFilters}
            filteredTitle="No matching items"
            filteredDescription="Try clearing your search or choosing a different type."
            emptyTitle="No chats or spaces yet"
            emptyDescription="Your chats, projects, workflows, knowledge bases, and agents will show up here."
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
          const succeededKeys = await onDelete(confirmItems);
          if (succeededKeys.size > 0) {
            selection.removeKeys(succeededKeys);
          }
        }}
        loading={isDeleting}
        title={confirmCopy.title}
        description={confirmCopy.description}
      />
    </Card>
  );
}

/**
 * Props for {@link StorageEntityRow}.
 */
interface StorageEntityRowProps {
  item: StorageEntityItem;
  isSelected: boolean;
  isDeleting: boolean;
  onToggle: () => void;
  onRequestDelete: () => void;
}

/**
 * Renders a single selectable row in the storage entities table.
 */
function StorageEntityRow({
  item,
  isSelected,
  isDeleting,
  onToggle,
  onRequestDelete,
}: StorageEntityRowProps) {
  const meta = STORAGE_ENTITY_META[item.type];
  const Icon = meta.icon;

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
              meta.tintClass,
            )}
          >
            <Icon className="size-4" />
          </div>
          <div className="min-w-0">
            <Link
              href={item.href}
              className="hover:text-primary block truncate text-sm leading-tight font-medium hover:underline"
              title={item.name}
            >
              {item.name}
            </Link>
            <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
              <span>{item.secondaryLabel}</span>
              {item.fileCount > 0 && item.type !== "knowledgebase" && (
                <span>
                  · {item.fileCount} {item.fileCount === 1 ? "file" : "files"}
                </span>
              )}
              {item.subtitle && (
                <span className="truncate">· {item.subtitle}</span>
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
            style={{ backgroundColor: meta.color }}
          />
          {meta.label}
        </Badge>
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        <div className="flex items-center justify-end gap-1.5">
          {!item.deletesFiles && item.bytes > 0 && (
            <Badge
              variant="secondary"
              className="px-1.5 py-0 text-[10px] font-normal"
              title="Chats and files are kept if this item is deleted"
            >
              Linked
            </Badge>
          )}
          <span>{formatStorageTotal(item.bytes)}</span>
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap sm:table-cell">
        {formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`Open ${item.name}`}
          >
            <Link href={item.href}>
              <ExternalLink className="size-4" />
            </Link>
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
