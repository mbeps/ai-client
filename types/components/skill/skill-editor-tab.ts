import type { SkillBundledFile } from "@/types/skill/skill";

/**
 * Props for the SkillEditorTab component.
 *
 * @author Maruf Bepary
 */
export interface SkillEditorTabProps {
  files: SkillBundledFile[];
  selectedFilePath: string;
  onSelectFile: (path: string) => void;
  activeContent: string;
  onChangeContent: (content: string) => void;
  onCreateFile: (path: string, initialContent?: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameFile: (oldPath: string, newPath: string) => void;
  onDeleteFile: (path: string) => void;
  onRenameFolder: (oldPrefix: string, newPrefix: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onMoveFile: (sourcePath: string, targetFolder: string) => boolean | undefined;
  emptyFolders?: string[];
  fileToMove?: string | null;
  onClearFileToMove?: () => void;
  onRequestMoveFile?: (path: string) => void;
  fileToRename?: string | null;
  onClearFileToRename?: () => void;
  onRequestRenameFile?: (path: string) => void;
  fileToDelete?: string | null;
  onClearFileToDelete?: () => void;
  onRequestDeleteFile?: (path: string) => void;
  isSkillMd: boolean;
  onSave: () => Promise<void> | void;
  isSaving: boolean;
  disabled?: boolean;
}
