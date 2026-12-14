"use client";

import { FilePlus, Files, FolderPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SkillDirectoryModals } from "@/components/skill/skill-directory-modals";
import { SkillDirectoryTreeItem } from "@/components/skill/skill-directory-tree-item";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { buildSkillTree } from "@/lib/skills/build-skill-tree";
import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Props for the SkillDirectoryPicker component.
 *
 * @author Maruf Bepary
 */
export interface SkillDirectoryPickerProps {
  files: SkillBundledFile[];
  selectedPath: string;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string, initialContent?: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameFile: (oldPath: string, newPath: string) => void;
  onDeleteFile: (path: string) => void;
  onRenameFolder: (oldPrefix: string, newPrefix: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onMoveFile: (sourcePath: string, targetFolder: string) => boolean | undefined;
  emptyFolders?: string[];
  externalMoveFile?: string | null;
  onClearExternalMoveFile?: () => void;
  externalRenameFile?: string | null;
  onClearExternalRenameFile?: () => void;
}

type ActiveDirectoryDialog =
  | { type: "none" }
  | { type: "create-file"; parent: string }
  | { type: "create-folder"; parent: string }
  | { type: "rename-file"; path: string }
  | { type: "rename-folder"; path: string }
  | { type: "delete-folder"; path: string }
  | { type: "move-file"; path: string };

/**
 * Directory section component for an Agent Skill rendered inside an Accordion.
 * Collapsed by default. Arrow is placed all the way to the right across the full width.
 * Actions (New File, New Folder) are located inside the accordion content above the tree view.
 *
 * @author Maruf Bepary
 */
export function SkillDirectoryPicker({
  files,
  selectedPath,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onRenameFolder,
  onDeleteFolder,
  onMoveFile,
  emptyFolders = [],
  externalMoveFile,
  onClearExternalMoveFile,
  externalRenameFile,
  onClearExternalRenameFile,
}: SkillDirectoryPickerProps) {
  const [activeDialog, setActiveDialog] = useState<ActiveDirectoryDialog>({
    type: "none",
  });

  useEffect(() => {
    if (!externalMoveFile) return;
    setActiveDialog({ type: "move-file", path: externalMoveFile });
    onClearExternalMoveFile?.();
  }, [externalMoveFile, onClearExternalMoveFile]);

  useEffect(() => {
    if (!externalRenameFile) return;
    setActiveDialog({ type: "rename-file", path: externalRenameFile });
    onClearExternalRenameFile?.();
  }, [externalRenameFile, onClearExternalRenameFile]);

  const tree = useMemo(
    () => buildSkillTree(files, emptyFolders),
    [files, emptyFolders],
  );

  const closeDialog = () => setActiveDialog({ type: "none" });

  return (
    <div className="w-full">
      <Accordion type="single" collapsible className="w-full">
        <AccordionItem
          value="directory"
          className="border-border/70 bg-card overflow-hidden rounded-lg border shadow-xs"
        >
          {/* Header Bar: Full-width trigger with Directory on left and Arrow all the way to right */}
          <div className="border-border/70 bg-muted/60 dark:bg-muted/30 w-full">
            <AccordionTrigger className="w-full items-center justify-between px-4 py-2.5 hover:no-underline [&>svg]:translate-y-0">
              <div className="flex items-center gap-2">
                <Files className="text-primary h-4 w-4" />
                <span className="text-sm font-semibold">Directory</span>
                <Badge
                  variant="secondary"
                  className="px-1.5 py-0 text-xs font-normal"
                >
                  {files.length + 1}
                </Badge>
              </div>
            </AccordionTrigger>
          </div>

          {/* Accordion Content: Action bar at top, followed by Tree View */}
          <AccordionContent className="p-0">
            <div className="border-border/50 bg-muted/40 flex items-center justify-between border-t px-3 py-1.5">
              <span className="text-muted-foreground text-xs font-medium">
                Actions
              </span>
              <TooltipProvider delayDuration={300}>
                <div className="flex items-center gap-1.5">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 text-xs font-medium"
                        onClick={() =>
                          setActiveDialog({ type: "create-file", parent: "" })
                        }
                        title="New File"
                        aria-label="New File"
                      >
                        <FilePlus className="h-3.5 w-3.5" />
                        <span>New File</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">New File</TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 text-xs font-medium"
                        onClick={() =>
                          setActiveDialog({ type: "create-folder", parent: "" })
                        }
                        title="New Folder"
                        aria-label="New Folder"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        <span>New Folder</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">New Folder</TooltipContent>
                  </Tooltip>
                </div>
              </TooltipProvider>
            </div>

            <div
              role="tree"
              aria-label="Skill directory"
              className="border-border/50 bg-muted/20 space-y-0.5 border-t p-2"
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
              }}
              onDrop={(e) => {
                e.preventDefault();
                const source = e.dataTransfer.getData("text/plain");
                if (source) {
                  onMoveFile(source, "");
                }
              }}
            >
              {tree.map((node) => (
                <SkillDirectoryTreeItem
                  key={node.id}
                  node={node}
                  selectedPath={selectedPath}
                  onSelect={onSelectFile}
                  onNewFile={(parent = "") =>
                    setActiveDialog({ type: "create-file", parent })
                  }
                  onNewFolder={(parent = "") =>
                    setActiveDialog({ type: "create-folder", parent })
                  }
                  onRenameFile={(path) =>
                    setActiveDialog({ type: "rename-file", path })
                  }
                  onDeleteFile={onDeleteFile}
                  onRenameFolder={(path) =>
                    setActiveDialog({ type: "rename-folder", path })
                  }
                  onDeleteFolder={(path) =>
                    setActiveDialog({ type: "delete-folder", path })
                  }
                  onRequestMoveFile={(path) =>
                    setActiveDialog({ type: "move-file", path })
                  }
                  onMoveFile={onMoveFile}
                />
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <SkillDirectoryModals
        files={files}
        emptyFolders={emptyFolders}
        fileDialogOpen={activeDialog.type === "create-file"}
        onCloseFileDialog={closeDialog}
        targetFileParent={
          activeDialog.type === "create-file" ? activeDialog.parent : ""
        }
        onCreateFile={onCreateFile}
        folderDialogOpen={activeDialog.type === "create-folder"}
        onCloseFolderDialog={closeDialog}
        targetFolderParent={
          activeDialog.type === "create-folder" ? activeDialog.parent : ""
        }
        onCreateFolder={onCreateFolder}
        renameFileDialogOpen={activeDialog.type === "rename-file"}
        onCloseRenameFileDialog={closeDialog}
        fileToRename={
          activeDialog.type === "rename-file" ? activeDialog.path : ""
        }
        onRenameFile={onRenameFile}
        renameFolderDialogOpen={activeDialog.type === "rename-folder"}
        onCloseRenameFolderDialog={closeDialog}
        folderToRename={
          activeDialog.type === "rename-folder" ? activeDialog.path : ""
        }
        onRenameFolder={onRenameFolder}
        deleteFolderDialogOpen={activeDialog.type === "delete-folder"}
        onCloseDeleteFolderDialog={closeDialog}
        folderToDelete={
          activeDialog.type === "delete-folder" ? activeDialog.path : ""
        }
        onDeleteFolder={onDeleteFolder}
        moveFileDialogOpen={activeDialog.type === "move-file"}
        onCloseMoveFileDialog={closeDialog}
        fileToMove={activeDialog.type === "move-file" ? activeDialog.path : ""}
        onMoveFile={onMoveFile}
      />
    </div>
  );
}
