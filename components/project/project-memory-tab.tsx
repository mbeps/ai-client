"use client";

import { Brain, Plus } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteMemories } from "@/actions/memories/delete-memories";
import { MemoryCard } from "@/components/memory/memory-card";
import { MemoryDialog } from "@/components/memory/memory-dialog";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import { sortByUpdatedAt } from "@/lib/sort-by-updated-at";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Memory } from "@/types/memory/memory";

/**
 * Props for the ProjectMemoryTab component.
 */
interface ProjectMemoryTabProps {
  /** ID of the project whose scoped memories should be displayed. */
  projectId: string;
}

/**
 * Displays and manages memories scoped to a single project.
 * Reuses `MemoryCard`, `MemoryDialog`, and `DeleteConfirmDialog` backed by the
 * shared `useAppStore().memories` slice so edits stay synchronized with `/settings/memory`.
 *
 * @param props.projectId - Owning project identifier
 * @returns Rendered project memory management tab
 * @author Maruf Bepary
 */
export function ProjectMemoryTab({ projectId }: ProjectMemoryTabProps) {
  const memories = useAppStore((state) => state.memories);
  const projects = useAppStore((state) => state.projects);
  const removeMemoriesFromStore = useAppStore((state) => state.removeMemories);

  const isMemoryEnabled =
    projects?.find((p) => p.id === projectId)?.memoryEnabled ?? true;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Memory | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();

  const projectMemories = useMemo(
    () => sortByUpdatedAt(memories.filter((m) => m.projectId === projectId)),
    [memories, projectId],
  );

  const handleOpenAdd = () => {
    setEditingMemory(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (memory: Memory) => {
    setEditingMemory(memory);
    setDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;

    startDeleteTransition(async () => {
      try {
        const res = await deleteMemories({ ids: [id] });
        if (!res.ok) {
          toast.error(res.error.message || "Failed to delete memory");
          return;
        }
        removeMemoriesFromStore([id]);
        toast.success("Memory deleted");
        setDeleteTarget(null);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to delete memory",
        );
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Project Memory</h2>
          <p className="text-muted-foreground text-sm">
            Facts and decisions shared across chats in this project.
          </p>
        </div>

        <Button onClick={handleOpenAdd} disabled={!isMemoryEnabled}>
          <Plus className="mr-2 h-4 w-4" />
          Add Memory
        </Button>
      </div>

      {!isMemoryEnabled && (
        <div className="bg-muted/50 text-muted-foreground rounded-lg border px-4 py-3 text-sm">
          Memory is disabled for this project. Re-enable it in the Settings tab
          to inject or add project memories.
        </div>
      )}

      {projectMemories.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-12 text-center">
          <Brain className="text-muted-foreground mb-3 h-8 w-8" />
          <p className="text-sm font-medium">No project memories yet</p>
          <p className="text-muted-foreground mt-1 max-w-md text-sm">
            Memories saved here are shared across all chats in this project. Add
            one manually or ask the AI to remember a project decision during a
            chat.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projectMemories.map((memory) => (
            <MemoryCard
              key={memory.id}
              memory={memory}
              onEdit={handleOpenEdit}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <MemoryDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        memory={editingMemory}
        projectId={projectId}
      />

      <DeleteConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Memory"
        description="Are you sure you want to delete this project memory? The AI will no longer remember this detail in this project."
        loading={isDeleting}
      />
    </div>
  );
}
