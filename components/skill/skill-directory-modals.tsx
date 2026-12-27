"use client";

import { FolderInput, Plus, Save, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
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
import type { SkillDirectoryModalsProps } from "@/types/components/skill/skill-directory-modals";
import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Returns whether a candidate folder path collides with or contains any existing empty folder.
 */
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

/**
 * Result of validating a user-entered folder or file path candidate.
 */
type PathCheckResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Trims, normalizes, and schema-validates a folder path candidate under the given parent directory.
 */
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
  if (newLower === oldLower) {
    return { ok: true, path: cleanedNew };
  }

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
  if (hasSkillPathCollision([...nextPaths, `${cleanedNew}/__folder_check__`])) {
    return {
      ok: false,
      error: `Folder "${cleanedNew}" conflicts with an existing path`,
    };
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
  deleteFileDialogOpen: boolean;
  onCloseDeleteFileDialog: () => void;
  fileToDelete: string;
  onDeleteFile: (filePath: string) => void;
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

  const handleDeleteFile = () => {
    props.onDeleteFile(props.fileToDelete);
    props.onCloseDeleteFileDialog();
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
              <label
                htmlFor="move-file-destination-input"
                className="text-sm font-medium"
              >
                Or Destination Folder Path
              </label>
              <Input
                id="move-file-destination-input"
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

      {/* Delete File */}
      <DeleteConfirmDialog
        isOpen={props.deleteFileDialogOpen}
        onClose={props.onCloseDeleteFileDialog}
        onConfirm={handleDeleteFile}
        title={`Delete File "${props.fileToDelete}"?`}
        description="This stages the file for deletion. Click Save Changes to apply."
        confirmLabel="Delete File"
      />
    </>
  );
}

/**
 * Props for {@link PathPromptDialog}.
 */
type PathPromptDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel: string;
  confirmIcon: ReactNode;
  onSubmit: (value: string) => boolean;
};

/**
 * Reusable modal dialog prompting the user for a file or folder path.
 */
function PathPromptDialog({
  open,
  onClose,
  title,
  description,
  initialValue,
  placeholder,
  confirmLabel,
  confirmIcon,
  onSubmit,
}: PathPromptDialogProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
    }
  }, [open, initialValue]);

  const handleConfirm = () => {
    if (onSubmit(value)) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="py-2">
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleConfirm()}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <X className="mr-2 h-4 w-4" />
            Cancel
          </Button>
          <Button onClick={handleConfirm}>
            {confirmIcon}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Modals collection for Agent Skill directory management:
 * Create file/folder, rename file/folder, move file, and confirm folder deletion.
 *
 * @author Maruf Bepary
 */
export function SkillDirectoryModals(props: SkillDirectoryModalsProps) {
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

  const handleCreateFile = (fileNameInput: string): boolean => {
    const res = validateNewSkillFilePath(
      fileNameInput,
      props.targetFileParent,
      props.files,
      props.emptyFolders ?? [],
    );
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }

    props.onCreateFile(res.path, `# ${res.path}\n\n`);
    toast.success(`Created file "${res.path}"`);
    return true;
  };

  const handleCreateFolder = (folderNameInput: string): boolean => {
    const res = validateFolderCandidate(
      folderNameInput,
      props.targetFolderParent,
    );
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    const fullFolderPath = res.path;
    if (
      hasSkillPathCollision([
        ...props.files.map((f) => f.path),
        `${fullFolderPath}/__folder_check__`,
      ])
    ) {
      toast.error(`Folder "${fullFolderPath}" conflicts with a file`);
      return false;
    }

    props.onCreateFolder(fullFolderPath);
    toast.success(`Created folder "${fullFolderPath}"`);
    return true;
  };

  const handleRenameFile = (newFilePathInput: string): boolean => {
    const res = validateRenamedSkillFilePath(
      newFilePathInput,
      props.fileToRename,
      props.files,
      props.emptyFolders ?? [],
    );
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }

    props.onRenameFile(props.fileToRename, res.path);
    toast.success("File renamed");
    return true;
  };

  const handleRenameFolder = (newFolderPathInput: string): boolean => {
    const res = validateRenamedSkillFolderPath(
      newFolderPathInput,
      props.folderToRename,
      props.files,
      availableFolders,
    );
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    props.onRenameFolder(props.folderToRename, res.path);
    toast.success("Folder renamed");
    return true;
  };

  return (
    <>
      <PathPromptDialog
        open={props.fileDialogOpen}
        onClose={props.onCloseFileDialog}
        title="New File"
        description={
          props.targetFileParent
            ? `Creating inside "${props.targetFileParent}/"`
            : "Create a new file in skill package"
        }
        initialValue=""
        placeholder="guide.md or script.py"
        confirmLabel="Create File"
        confirmIcon={<Plus className="mr-2 h-4 w-4" />}
        onSubmit={handleCreateFile}
      />

      <PathPromptDialog
        open={props.folderDialogOpen}
        onClose={props.onCloseFolderDialog}
        title="New Folder"
        description={
          props.targetFolderParent
            ? `Creating subfolder inside "${props.targetFolderParent}/"`
            : "Create a new folder in skill package"
        }
        initialValue=""
        placeholder="references, scripts, or assets"
        confirmLabel="Create Folder"
        confirmIcon={<Plus className="mr-2 h-4 w-4" />}
        onSubmit={handleCreateFolder}
      />

      <PathPromptDialog
        open={props.renameFileDialogOpen}
        onClose={props.onCloseRenameFileDialog}
        title="Rename File"
        description={`Update path for ${props.fileToRename}`}
        initialValue={props.fileToRename}
        confirmLabel="Rename"
        confirmIcon={<Save className="mr-2 h-4 w-4" />}
        onSubmit={handleRenameFile}
      />

      <PathPromptDialog
        open={props.renameFolderDialogOpen}
        onClose={props.onCloseRenameFolderDialog}
        title="Rename Folder"
        description="Updates path prefix for all files in this folder."
        initialValue={props.folderToRename}
        confirmLabel="Rename Folder"
        confirmIcon={<Save className="mr-2 h-4 w-4" />}
        onSubmit={handleRenameFolder}
      />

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
        deleteFileDialogOpen={props.deleteFileDialogOpen}
        onCloseDeleteFileDialog={props.onCloseDeleteFileDialog}
        fileToDelete={props.fileToDelete}
        onDeleteFile={props.onDeleteFile}
        affectedFilesCount={affectedFilesCount}
      />
    </>
  );
}
