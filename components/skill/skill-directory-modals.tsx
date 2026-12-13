"use client";

import { FolderInput, Plus, Save, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getAllFolders } from "@/lib/skills/get-all-folders";
import { cleanPath } from "@/lib/skills/skill-tree-utils";
import {
  hasSkillPathCollision,
  isSkillBodyPath,
  SKILL_FILE_PATH_ERROR,
  skillBundledFilePathSchema,
} from "@/schemas/skill/skill-file";
import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Represents skill directory modals props.
 *
 * @author Maruf Bepary
 */
export interface SkillDirectoryModalsProps {
  files: SkillBundledFile[];
  emptyFolders?: string[];
  fileDialogOpen: boolean;
  onCloseFileDialog: () => void;
  targetFileParent: string;
  onCreateFile: (path: string, initialContent?: string) => void;

  folderDialogOpen: boolean;
  onCloseFolderDialog: () => void;
  targetFolderParent: string;
  onCreateFolder: (folderPath: string) => void;

  renameFileDialogOpen: boolean;
  onCloseRenameFileDialog: () => void;
  fileToRename: string;
  onRenameFile: (oldPath: string, newPath: string) => void;

  renameFolderDialogOpen: boolean;
  onCloseRenameFolderDialog: () => void;
  folderToRename: string;
  onRenameFolder: (oldPrefix: string, newPrefix: string) => void;

  deleteFolderDialogOpen: boolean;
  onCloseDeleteFolderDialog: () => void;
  folderToDelete: string;
  onDeleteFolder: (folderPath: string) => void;

  moveFileDialogOpen: boolean;
  onCloseMoveFileDialog: () => void;
  fileToMove: string;
  onMoveFile: (sourcePath: string, targetFolder: string) => boolean | undefined;
}

function hasEmptyFolderConflict(
  candidatePath: string,
  emptyFolders: string[] = [],
): boolean {
  const lower = candidatePath.toLowerCase();
  return emptyFolders.some((ef) => {
    const efLower = cleanPath(ef).toLowerCase();
    return efLower === lower || efLower.startsWith(`${lower}/`);
  });
}

type PathCheckResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

function validateFolderCandidate(raw: string, parent: string): PathCheckResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Folder name is required" };
  }
  if (trimmed.includes("\\") || parent.includes("\\")) {
    return { ok: false, error: SKILL_FILE_PATH_ERROR };
  }
  const candidate = parent ? `${cleanPath(parent)}/${trimmed}` : trimmed;
  const cleaned = cleanPath(candidate);
  if (!cleaned) {
    return { ok: false, error: "Folder name is required" };
  }
  const parsed = skillBundledFilePathSchema.safeParse(
    `${cleaned}/placeholder.md`,
  );
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  return { ok: true, path: cleaned };
}

/**
 * Validates new skill file path.
 *
 * @param raw - Raw input data to process
 * @param targetParent - Target target parent
 * @param files - Target files
 * @param emptyFolders - Empty folders in the directory
 * @returns The resolved result
 * @author Maruf Bepary
 */
function validateNewSkillFilePath(
  raw: string,
  targetParent: string,
  files: SkillBundledFile[],
  emptyFolders: string[],
): PathCheckResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "File name is required" };
  }
  const candidate = targetParent ? `${targetParent}/${trimmed}` : trimmed;
  if (isSkillBodyPath(candidate)) {
    return {
      ok: false,
      error: "SKILL.md is the main instruction file at root",
    };
  }
  const parsed = skillBundledFilePathSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  const fullPath = parsed.data;
  if (
    hasSkillPathCollision([...files.map((f) => f.path), fullPath]) ||
    hasEmptyFolderConflict(fullPath, emptyFolders)
  ) {
    return { ok: false, error: `File or folder "${fullPath}" already exists` };
  }
  return { ok: true, path: fullPath };
}

/**
 * Validates renamed skill file path.
 *
 * @param newInput - Target new input
 * @param fileToRename - Target file to rename
 * @param files - Target files
 * @param emptyFolders - Empty folders in the directory
 * @returns The resolved result
 * @author Maruf Bepary
 */
function validateRenamedSkillFilePath(
  newInput: string,
  fileToRename: string,
  files: SkillBundledFile[],
  emptyFolders: string[],
): PathCheckResult {
  const trimmed = newInput.trim();
  if (!trimmed) {
    return { ok: false, error: "New file path is required" };
  }
  if (isSkillBodyPath(trimmed)) {
    return { ok: false, error: "Cannot rename to SKILL.md" };
  }
  const parsed = skillBundledFilePathSchema.safeParse(trimmed);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  const cleaned = parsed.data;
  const targetLower = cleanPath(fileToRename).toLowerCase();
  const otherPaths = files
    .filter((f) => cleanPath(f.path).toLowerCase() !== targetLower)
    .map((f) => f.path);

  if (
    hasSkillPathCollision([...otherPaths, cleaned]) ||
    hasEmptyFolderConflict(cleaned, emptyFolders)
  ) {
    return { ok: false, error: `File or folder "${cleaned}" already exists` };
  }
  return { ok: true, path: cleaned };
}

/**
 * Validates renamed skill folder path.
 */
function validateRenamedSkillFolderPath(
  newInput: string,
  folderToRename: string,
  files: SkillBundledFile[],
  availableFolders: string[],
): PathCheckResult {
  const folderCheck = validateFolderCandidate(newInput, "");
  if (!folderCheck.ok) {
    return folderCheck;
  }
  const cleanedNew = folderCheck.path;
  const cleanedOld = cleanPath(folderToRename);
  const newLower = cleanedNew.toLowerCase();
  const oldLower = cleanedOld.toLowerCase();

  if (newLower.startsWith(`${oldLower}/`)) {
    return { ok: false, error: "Cannot move a folder into itself" };
  }
  if (newLower !== oldLower) {
    const existingFolderConflict = availableFolders.some((f) => {
      const fLower = cleanPath(f).toLowerCase();
      if (fLower === oldLower || fLower.startsWith(`${oldLower}/`)) {
        return false;
      }
      return fLower === newLower || fLower.startsWith(`${newLower}/`);
    });
    if (existingFolderConflict) {
      return { ok: false, error: `Folder "${cleanedNew}" already exists` };
    }

    const oldSlash = `${oldLower}/`;
    const nextPaths: string[] = [];
    for (const f of files) {
      const fp = cleanPath(f.path);
      if (fp.toLowerCase().startsWith(oldSlash)) {
        const remapped = `${cleanedNew}/${fp.slice(oldSlash.length)}`;
        const parsed = skillBundledFilePathSchema.safeParse(remapped);
        if (!parsed.success) {
          return { ok: false, error: parsed.error.issues[0].message };
        }
        nextPaths.push(parsed.data);
      } else {
        nextPaths.push(fp);
      }
    }
    if (
      hasSkillPathCollision([...nextPaths, `${cleanedNew}/__folder_check__`])
    ) {
      return {
        ok: false,
        error: `Folder "${cleanedNew}" conflicts with an existing path`,
      };
    }
  }
  return { ok: true, path: cleanedNew };
}

/**
 * Represents move or delete folder modals props.
 *
 * @author Maruf Bepary
 */
type MoveOrDeleteFolderModalsProps = {
  moveFileDialogOpen: boolean;
  onCloseMoveFileDialog: () => void;
  fileToMove: string;
  onMoveFile: (sourcePath: string, targetFolder: string) => boolean | undefined;
  availableFolders: string[];
  deleteFolderDialogOpen: boolean;
  onCloseDeleteFolderDialog: () => void;
  folderToDelete: string;
  onDeleteFolder: (folderPath: string) => void;
  affectedFilesCount: number;
};

/**
 * Renders the move or delete folder modals component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function MoveOrDeleteFolderModals(props: MoveOrDeleteFolderModalsProps) {
  const [selectedMoveFolder, setSelectedMoveFolder] = useState("");

  useEffect(() => {
    if (props.moveFileDialogOpen) {
      setSelectedMoveFolder("");
    }
  }, [props.moveFileDialogOpen]);

  const handleMoveFile = () => {
    try {
      const result = props.onMoveFile(props.fileToMove, selectedMoveFolder);
      if (result === false) return;
      props.onCloseMoveFileDialog();
      const destLabel = selectedMoveFolder
        ? `"${selectedMoveFolder}/"`
        : "root";
      toast.success(`Moved "${props.fileToMove}" to ${destLabel}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to move file");
    }
  };

  const handleDeleteFolder = () => {
    props.onDeleteFolder(props.folderToDelete);
    props.onCloseDeleteFolderDialog();
    toast.success(`Folder "${props.folderToDelete}" deleted`);
  };

  return (
    <>
      {/* Move File */}
      <Dialog
        open={props.moveFileDialogOpen}
        onOpenChange={(o) => !o && props.onCloseMoveFileDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move File</DialogTitle>
            <DialogDescription>
              Select destination folder for &quot;{props.fileToMove}&quot;.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Quick Destination</label>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant={selectedMoveFolder === "" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedMoveFolder("")}
                  className="h-8 text-xs font-medium"
                >
                  Root (/)
                </Button>
                {props.availableFolders.map((folder) => (
                  <Button
                    key={folder}
                    type="button"
                    variant={
                      selectedMoveFolder === folder ? "default" : "outline"
                    }
                    size="sm"
                    onClick={() => setSelectedMoveFolder(folder)}
                    className="h-8 text-xs font-medium"
                  >
                    {folder}/
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                Or Destination Folder Path
              </label>
              <Input
                value={selectedMoveFolder}
                onChange={(e) => setSelectedMoveFolder(e.target.value)}
                placeholder="e.g. references, scripts/utils"
                className="h-9 text-sm"
                onKeyDown={(e) => e.key === "Enter" && handleMoveFile()}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={props.onCloseMoveFileDialog}>
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
            <Button onClick={handleMoveFile}>
              <FolderInput className="mr-2 h-4 w-4" />
              Move File
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Folder */}
      <DeleteConfirmDialog
        isOpen={props.deleteFolderDialogOpen}
        onClose={props.onCloseDeleteFolderDialog}
        onConfirm={handleDeleteFolder}
        title={`Delete Folder "${props.folderToDelete}"?`}
        description={`Are you sure you want to delete this folder and its ${props.affectedFilesCount} contained file(s)? This action cannot be undone.`}
        confirmLabel="Delete Folder"
      />
    </>
  );
}

/**
 * Modals collection for Agent Skill directory management:
 * Create file/folder, rename file/folder, move file, and confirm folder deletion.
 *
 * @author Maruf Bepary
 */
export function SkillDirectoryModals(props: SkillDirectoryModalsProps) {
  const [fileNameInput, setFileNameInput] = useState("");
  const [folderNameInput, setFolderNameInput] = useState("");
  const [newFilePathInput, setNewFilePathInput] = useState(props.fileToRename);
  const [newFolderPathInput, setNewFolderPathInput] = useState(
    props.folderToRename,
  );

  useEffect(() => {
    if (props.fileDialogOpen) {
      setFileNameInput("");
    }
  }, [props.fileDialogOpen]);

  useEffect(() => {
    if (props.folderDialogOpen) {
      setFolderNameInput("");
    }
  }, [props.folderDialogOpen]);

  useEffect(() => {
    if (props.renameFileDialogOpen) {
      setNewFilePathInput(props.fileToRename);
    }
  }, [props.renameFileDialogOpen, props.fileToRename]);

  useEffect(() => {
    if (props.renameFolderDialogOpen) {
      setNewFolderPathInput(props.folderToRename);
    }
  }, [props.renameFolderDialogOpen, props.folderToRename]);

  const availableFolders = useMemo(
    () => getAllFolders(props.files, props.emptyFolders),
    [props.files, props.emptyFolders],
  );

  const affectedFilesCount = useMemo(() => {
    if (!props.folderToDelete) return 0;
    const prefix = `${cleanPath(props.folderToDelete)}/`;
    return props.files.filter((f) => cleanPath(f.path).startsWith(prefix))
      .length;
  }, [props.files, props.folderToDelete]);

  const handleCreateFile = () => {
    const res = validateNewSkillFilePath(
      fileNameInput,
      props.targetFileParent,
      props.files,
      props.emptyFolders ?? [],
    );
    if (!res.ok) {
      return toast.error(res.error);
    }

    props.onCreateFile(res.path, `# ${res.path}\n\n`);
    setFileNameInput("");
    props.onCloseFileDialog();
    toast.success(`Created file "${res.path}"`);
  };

  const handleCreateFolder = () => {
    const res = validateFolderCandidate(
      folderNameInput,
      props.targetFolderParent,
    );
    if (!res.ok) {
      return toast.error(res.error);
    }
    const fullFolderPath = res.path;
    if (
      hasSkillPathCollision([
        ...props.files.map((f) => f.path),
        `${fullFolderPath}/__folder_check__`,
      ])
    ) {
      return toast.error(`Folder "${fullFolderPath}" conflicts with a file`);
    }

    props.onCreateFolder(fullFolderPath);
    setFolderNameInput("");
    props.onCloseFolderDialog();
    toast.success(`Created folder "${fullFolderPath}"`);
  };

  const handleRenameFile = () => {
    const res = validateRenamedSkillFilePath(
      newFilePathInput,
      props.fileToRename,
      props.files,
      props.emptyFolders ?? [],
    );
    if (!res.ok) {
      return toast.error(res.error);
    }

    props.onRenameFile(props.fileToRename, res.path);
    props.onCloseRenameFileDialog();
    toast.success("File renamed");
  };

  const handleRenameFolder = () => {
    const res = validateRenamedSkillFolderPath(
      newFolderPathInput,
      props.folderToRename,
      props.files,
      availableFolders,
    );
    if (!res.ok) {
      return toast.error(res.error);
    }
    props.onRenameFolder(props.folderToRename, res.path);
    props.onCloseRenameFolderDialog();
    toast.success("Folder renamed");
  };

  return (
    <>
      {/* Create File */}
      <Dialog
        open={props.fileDialogOpen}
        onOpenChange={(o) => !o && props.onCloseFileDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New File</DialogTitle>
            <DialogDescription>
              {props.targetFileParent
                ? `Creating inside "${props.targetFileParent}/"`
                : "Create a new file in skill package"}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={fileNameInput}
              onChange={(e) => setFileNameInput(e.target.value)}
              placeholder="guide.md or script.py"
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && handleCreateFile()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={props.onCloseFileDialog}>
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
            <Button onClick={handleCreateFile}>
              <Plus className="mr-2 h-4 w-4" />
              Create File
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Folder */}
      <Dialog
        open={props.folderDialogOpen}
        onOpenChange={(o) => !o && props.onCloseFolderDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Folder</DialogTitle>
            <DialogDescription>
              {props.targetFolderParent
                ? `Creating subfolder inside "${props.targetFolderParent}/"`
                : "Create a new folder in skill package"}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={folderNameInput}
              onChange={(e) => setFolderNameInput(e.target.value)}
              placeholder="references, scripts, or assets"
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && handleCreateFolder()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={props.onCloseFolderDialog}>
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
            <Button onClick={handleCreateFolder}>
              <Plus className="mr-2 h-4 w-4" />
              Create Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename File */}
      <Dialog
        open={props.renameFileDialogOpen}
        onOpenChange={(o) => !o && props.onCloseRenameFileDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename File</DialogTitle>
            <DialogDescription>
              Update path for {props.fileToRename}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newFilePathInput}
              onChange={(e) => setNewFilePathInput(e.target.value)}
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && handleRenameFile()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={props.onCloseRenameFileDialog}>
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
            <Button onClick={handleRenameFile}>
              <Save className="mr-2 h-4 w-4" />
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Folder */}
      <Dialog
        open={props.renameFolderDialogOpen}
        onOpenChange={(o) => !o && props.onCloseRenameFolderDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Folder</DialogTitle>
            <DialogDescription>
              Updates path prefix for all files in this folder.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newFolderPathInput}
              onChange={(e) => setNewFolderPathInput(e.target.value)}
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && handleRenameFolder()}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={props.onCloseRenameFolderDialog}>
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
            <Button onClick={handleRenameFolder}>
              <Save className="mr-2 h-4 w-4" />
              Rename Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MoveOrDeleteFolderModals
        moveFileDialogOpen={props.moveFileDialogOpen}
        onCloseMoveFileDialog={props.onCloseMoveFileDialog}
        fileToMove={props.fileToMove}
        onMoveFile={props.onMoveFile}
        availableFolders={availableFolders}
        deleteFolderDialogOpen={props.deleteFolderDialogOpen}
        onCloseDeleteFolderDialog={props.onCloseDeleteFolderDialog}
        folderToDelete={props.folderToDelete}
        onDeleteFolder={props.onDeleteFolder}
        affectedFilesCount={affectedFilesCount}
      />
    </>
  );
}
