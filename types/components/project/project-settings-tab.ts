/**
 * Represents project settings tab props.
 *
 * @author Maruf Bepary
 */
export interface ProjectSettingsTabProps {
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  memoryEnabled?: boolean;
  onMemoryEnabledChange?: (value: boolean) => void;
  autoSaveMemory?: boolean;
  onAutoSaveMemoryChange?: (value: boolean) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
}
