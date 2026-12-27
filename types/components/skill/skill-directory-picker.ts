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
  externalDeleteFile?: string | null;
  onClearExternalDeleteFile?: () => void;
}
