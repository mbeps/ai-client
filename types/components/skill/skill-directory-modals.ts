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

  deleteFileDialogOpen: boolean;
  onCloseDeleteFileDialog: () => void;
  fileToDelete: string;
  onDeleteFile: (filePath: string) => void;

  moveFileDialogOpen: boolean;
  onCloseMoveFileDialog: () => void;
  fileToMove: string;
  onMoveFile: (sourcePath: string, targetFolder: string) => boolean | undefined;
}
