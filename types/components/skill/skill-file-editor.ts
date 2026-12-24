/**
 * Represents skill file editor props.
 *
 * @author Maruf Bepary
 */
export interface SkillFileEditorProps {
  filePath: string;
  content: string;
  onChangeContent: (value: string) => void;
  onRename?: () => void;
  onMove?: () => void;
  onDelete?: () => void;
}
