"use client";

import { Brain, CheckSquare, Plus, Square, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteMemories } from "@/actions/memories/delete-memories";
import { toggleMemoryEnabled } from "@/actions/user-settings/toggle-memory-enabled";
import { MemoryCard } from "@/components/memory/memory-card";
import { MemoryDialog } from "@/components/memory/memory-dialog";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Memory } from "@/types/memory/memory";

/**
 * Represents memory selection toolbar props.
 *
 * @author Maruf Bepary
 */
type MemorySelectionToolbarProps = {
  scopeFilter: "global" | "all";
  onScopeFilterChange: (scope: "global" | "all") => void;
  hasProjectMemories: boolean;
  isAllSelected: boolean;
  selectedCount: number;
  onToggleSelectAll: () => void;
  onBulkDelete: () => void;
};

/**
 * Renders the memory selection toolbar component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function MemorySelectionToolbar(props: MemorySelectionToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {props.hasProjectMemories && (
        <div
          className="bg-muted inline-flex items-center rounded-md p-0.5"
          role="group"
          aria-label="Filter memories by scope"
        >
          <Button
            variant={props.scopeFilter === "global" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => props.onScopeFilterChange("global")}
            aria-pressed={props.scopeFilter === "global"}
            className="h-8 px-2.5 text-xs"
          >
            Global
          </Button>
          <Button
            variant={props.scopeFilter === "all" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => props.onScopeFilterChange("all")}
            aria-pressed={props.scopeFilter === "all"}
            className="h-8 px-2.5 text-xs"
          >
            All
          </Button>
        </div>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={props.onToggleSelectAll}
        className="h-9 gap-2"
      >
        {props.isAllSelected ? (
          <CheckSquare className="h-4 w-4" />
        ) : (
          <Square className="h-4 w-4" />
        )}
        <span>{props.isAllSelected ? "Deselect All" : "Select All"}</span>
        {props.selectedCount > 0 && (
          <Badge
            variant="secondary"
            className="ml-0.5 rounded-full px-1.5 py-0 text-[11px] leading-tight"
          >
            {props.selectedCount}
          </Badge>
        )}
      </Button>

      {props.selectedCount > 0 && (
        <Button
          variant="destructive"
          size="sm"
          onClick={props.onBulkDelete}
          className="h-9 gap-1.5"
        >
          <Trash2 className="h-4 w-4" />
          <span>Delete Selected</span>
        </Button>
      )}
    </div>
  );
}

/**
 * Represents memory header actions props.
 *
 * @author Maruf Bepary
 */
type MemoryHeaderActionsProps = {
  isMemoryEnabled: boolean;
  isToggling: boolean;
  onToggleMemory: (checked: boolean) => void;
  onOpenAdd: () => void;
};

/**
 * Renders the memory header actions component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function MemoryHeaderActions(props: MemoryHeaderActionsProps) {
  return (
    <div className="flex items-center gap-3 max-sm:w-full">
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex shrink-0 items-center">
            <Switch
              id="memory-toggle"
              checked={props.isMemoryEnabled}
              onCheckedChange={props.onToggleMemory}
              disabled={props.isToggling}
              aria-label="Toggle memory"
            />
          </div>
        </TooltipTrigger>
        <TooltipContent>
          {props.isMemoryEnabled ? "Disable memory" : "Enable memory"}
        </TooltipContent>
      </Tooltip>

      <Button
        onClick={props.onOpenAdd}
        disabled={!props.isMemoryEnabled}
        className="max-sm:flex-1"
        title={
          !props.isMemoryEnabled
            ? "Enable memory to add new memories"
            : undefined
        }
      >
        <Plus className="mr-2 h-4 w-4" />
        Add Memory
      </Button>
    </div>
  );
}

/**
 * Represents delete memories alert dialog props.
 *
 * @author Maruf Bepary
 */
type DeleteMemoriesAlertDialogProps = {
  targetDeleteIds: string[] | null;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmDelete: () => void;
};

/**
 * Renders the delete memories alert dialog component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function DeleteMemoriesAlertDialog(props: DeleteMemoriesAlertDialogProps) {
  const isMultiple = Boolean(
    props.targetDeleteIds && props.targetDeleteIds.length > 1,
  );
  const count = props.targetDeleteIds?.length ?? 0;

  return (
    <DeleteConfirmDialog
      isOpen={Boolean(
        props.targetDeleteIds && props.targetDeleteIds.length > 0,
      )}
      onClose={() => props.onOpenChange(false)}
      onConfirm={props.onConfirmDelete}
      title={isMultiple ? `Delete ${count} Memories` : "Delete Memory"}
      description={
        isMultiple
          ? `Are you sure you want to delete ${count} memories? The AI will no longer remember these details.`
          : "Are you sure you want to delete this memory? The AI will no longer remember this detail."
      }
      loading={props.isDeleting}
    />
  );
}

/**
 * Custom hook that provides use memory selection functionality.
 *
 * @param memories - Target memories
 * @param removeMemoriesFromStore - Target remove memories from store
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useMemorySelection(
  memories: Memory[],
  removeMemoriesFromStore: (ids: string[]) => void,
) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [targetDeleteIds, setTargetDeleteIds] = useState<string[] | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();

  const handleToggleSelect = (memory: Memory) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(memory.id)) {
        next.delete(memory.id);
      } else {
        next.add(memory.id);
      }
      return next;
    });
  };

  const visibleIds = new Set(memories.map((m) => m.id));

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleToggleSelectAll = () => {
    const selectedVisibleCount = [...selectedIds].filter((id) =>
      visibleIds.has(id),
    ).length;
    if (selectedVisibleCount === memories.length) {
      clearSelection();
    } else {
      setSelectedIds(new Set(memories.map((m) => m.id)));
    }
  };

  const handleSingleDelete = (memory: Memory) => {
    setTargetDeleteIds([memory.id]);
  };

  const handleBulkDelete = () => {
    const visibleSelected = Array.from(selectedIds).filter((id) =>
      visibleIds.has(id),
    );
    if (visibleSelected.length === 0) return;
    setTargetDeleteIds(visibleSelected);
  };

  const handleConfirmDelete = () => {
    if (!targetDeleteIds || targetDeleteIds.length === 0) return;

    const idsToDelete = [...targetDeleteIds];
    startDeleteTransition(async () => {
      try {
        const res = await deleteMemories({ ids: idsToDelete });
        if (!res.ok) {
          toast.error(res.error.message || "Failed to delete memories");
          return;
        }
        removeMemoriesFromStore(idsToDelete);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of idsToDelete) {
            next.delete(id);
          }
          return next;
        });
        toast.success(
          idsToDelete.length === 1
            ? "Memory deleted"
            : `${idsToDelete.length} memories deleted`,
        );
        setTargetDeleteIds(null);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to delete memories",
        );
      }
    });
  };

  const selectedVisibleCount = [...selectedIds].filter((id) =>
    visibleIds.has(id),
  ).length;
  const isAllSelected =
    memories.length > 0 && selectedVisibleCount === memories.length;

  return {
    selectedIds,
    isAllSelected,
    targetDeleteIds,
    setTargetDeleteIds,
    isDeleting,
    clearSelection,
    handleToggleSelect,
    handleToggleSelectAll,
    handleSingleDelete,
    handleBulkDelete,
    handleConfirmDelete,
  };
}

/**
 * Settings page for inspecting, managing, and toggling persistent user memories.
 *
 * @author Maruf Bepary
 */
export default function MemoryPage() {
  const memories = useAppStore((state) => state.memories);
  const projects = useAppStore((state) => state.projects);
  const loadMemories = useAppStore((state) => state.loadMemories);
  const loadProjects = useAppStore((state) => state.loadProjects);
  const removeMemoriesFromStore = useAppStore((state) => state.removeMemories);
  const userSettings = useAppStore((state) => state.userSettings);
  const loadUserSettings = useAppStore((state) => state.loadUserSettings);
  const updateUserSettingsState = useAppStore(
    (state) => state.updateUserSettingsState,
  );

  const [scopeFilter, setScopeFilter] = useState<"global" | "all">("global");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null);
  const [isToggling, startToggleTransition] = useTransition();

  const projectNameById = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects],
  );
  const hasProjectMemories = useMemo(
    () => memories.some((m) => Boolean(m.projectId)),
    [memories],
  );
  const visibleMemories = useMemo(
    () =>
      scopeFilter === "all" ? memories : memories.filter((m) => !m.projectId),
    [memories, scopeFilter],
  );

  const {
    selectedIds,
    isAllSelected,
    targetDeleteIds,
    setTargetDeleteIds,
    isDeleting,
    clearSelection,
    handleToggleSelect,
    handleToggleSelectAll,
    handleSingleDelete,
    handleBulkDelete,
    handleConfirmDelete,
  } = useMemorySelection(visibleMemories, removeMemoriesFromStore);

  const handleScopeFilterChange = (nextScope: "global" | "all") => {
    setScopeFilter(nextScope);
    clearSelection();
  };

  const isMemoryEnabled = userSettings?.memoryEnabled ?? true;

  const handleMount = useCallback(() => {
    loadMemories();
    loadProjects();
    loadUserSettings();
  }, [loadMemories, loadProjects, loadUserSettings]);

  const handleOpenAdd = () => {
    setEditingMemory(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (memory: Memory) => {
    setEditingMemory(memory);
    setDialogOpen(true);
  };

  const handleToggleMemory = (checked: boolean) => {
    startToggleTransition(async () => {
      const prevEnabled = isMemoryEnabled;
      try {
        if (userSettings) {
          updateUserSettingsState({ memoryEnabled: checked });
        }
        const res = await toggleMemoryEnabled(checked);
        if (!res.ok) {
          if (userSettings) {
            updateUserSettingsState({ memoryEnabled: prevEnabled });
          }
          toast.error(res.error.message || "Failed to update memory setting");
          return;
        }
        updateUserSettingsState(res.value);
        toast.success(checked ? "Memory enabled" : "Memory disabled");
      } catch (err) {
        if (userSettings) {
          updateUserSettingsState({ memoryEnabled: prevEnabled });
        }
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to update memory setting",
        );
      }
    });
  };

  return (
    <>
      <ResourceListPage
        icon={<Brain className="text-primary h-8 w-8" />}
        title="Memory"
        description="Facts, preferences, and details remembered across your chats."
        items={visibleMemories}
        columns={2}
        renderCard={(memory) => (
          <MemoryCard
            key={memory.id}
            memory={memory}
            badge={
              memory.projectId
                ? (projectNameById.get(memory.projectId) ?? "Project")
                : undefined
            }
            isSelected={selectedIds.has(memory.id)}
            onToggleSelect={handleToggleSelect}
            onEdit={handleOpenEdit}
            onDelete={handleSingleDelete}
          />
        )}
        extraFilters={
          visibleMemories.length > 0 || hasProjectMemories ? (
            <MemorySelectionToolbar
              scopeFilter={scopeFilter}
              onScopeFilterChange={handleScopeFilterChange}
              hasProjectMemories={hasProjectMemories}
              isAllSelected={isAllSelected}
              selectedCount={selectedIds.size}
              onToggleSelectAll={handleToggleSelectAll}
              onBulkDelete={handleBulkDelete}
            />
          ) : null
        }
        emptyStateMessage="No memories yet. The AI can remember facts as you chat, or you can add them manually."
        searchPlaceholder="Search memories..."
        onMount={handleMount}
        action={
          <MemoryHeaderActions
            isMemoryEnabled={isMemoryEnabled}
            isToggling={isToggling}
            onToggleMemory={handleToggleMemory}
            onOpenAdd={handleOpenAdd}
          />
        }
        filterFn={(m, q) => m.content.toLowerCase().includes(q.toLowerCase())}
      />

      <MemoryDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        memory={editingMemory}
      />

      <DeleteMemoriesAlertDialog
        targetDeleteIds={targetDeleteIds}
        isDeleting={isDeleting}
        onOpenChange={(open) => !open && setTargetDeleteIds(null)}
        onConfirmDelete={handleConfirmDelete}
      />
    </>
  );
}
