import type { SkillTreeNode } from "@/types/skill/skill-tree-node";

/**
 * Represents skill directory tree item props.
 *
 * @author Maruf Bepary
 */
export interface SkillDirectoryTreeItemProps {
  node: SkillTreeNode;
  selectedPath: string;
  onSelect: (path: string) => void;
  onNewFile: (folderPath?: string) => void;
  onNewFolder: (parentFolder?: string) => void;
  onRenameFile: (oldPath: string) => void;
  onDeleteFile: (path: string) => void;
  onRenameFolder: (folderPath: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onRequestMoveFile?: (filePath: string) => void;
  onMoveFile?: (sourcePath: string, targetFolderPath: string) => void;
  level?: number;
}
