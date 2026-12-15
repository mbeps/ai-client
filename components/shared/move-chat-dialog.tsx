"use client";

import { Folder, Inbox } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";

const log = getLogger(["app", "chat", "move-dialog"]);

/**
 * Represents move chat dialog props.
 *
 * @author Maruf Bepary
 */
interface MoveChatDialogProps {
  /** Whether the dialog is currently open. */
  isOpen: boolean;
  /** Callback fired when the dialog should close. */
  onClose: () => void;
  /** The ID of the chat to be moved. */
  chatId: string;
  /** The current project ID of the chat, if any. */
  currentProjectId?: string | null;
}

/**
 * A search-enabled dialog that allows users to move a chat to a project.
 * Uses Shadcn UI's Command component for quick filtering.
 *
 */
export function MoveChatDialog({
  isOpen,
  onClose,
  chatId,
  currentProjectId,
}: MoveChatDialogProps) {
  useResourceHydration(["projects"]);
  const projects = useAppStore((state) => state.projects);
  const moveChatDb = useAppStore((state) => state.moveChatDb);
  const [isLoading, setIsLoading] = useState(false);
  const inFlightRef = useRef(false);

  const handleSelect = async (projectId: string | null) => {
    if (inFlightRef.current) return;
    if (projectId === (currentProjectId ?? null)) {
      onClose();
      return;
    }

    inFlightRef.current = true;
    setIsLoading(true);
    try {
      const res = await moveChatDb(chatId, projectId);
      if (res && typeof res === "object" && "ok" in res && !res.ok) {
        toast.error(res.error?.message || "Failed to move chat");
        return;
      }
      toast.success(
        projectId ? "Chat moved to project" : "Chat moved to no project",
      );
      onClose();
    } catch (error) {
      toast.error("Failed to move chat");
      log.error("Failed to move chat", { error });
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isLoading) onClose();
      }}
      title="Move Chat"
      description="Select a project to move this chat to."
    >
      <CommandInput placeholder="Search projects..." disabled={isLoading} />
      <CommandList>
        <CommandEmpty>No projects found.</CommandEmpty>
        <CommandGroup heading="Actions">
          <CommandItem
            onSelect={() => handleSelect(null)}
            disabled={isLoading}
            className="cursor-pointer"
          >
            <Inbox className="mr-2 h-4 w-4" />
            <span>No Project</span>
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Projects">
          {projects.map((project) => (
            <CommandItem
              key={project.id}
              onSelect={() => handleSelect(project.id)}
              disabled={isLoading}
              className="cursor-pointer"
            >
              <Folder className="mr-2 h-4 w-4" />
              <span>{project.name}</span>
              {project.id === currentProjectId && (
                <span className="text-muted-foreground ml-auto text-xs">
                  Current
                </span>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
