/**
 * Props for the SkillDetailsTab component.
 *
 * @author Maruf Bepary
 */
export interface SkillDetailsTabProps {
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  name: string;
  onNameChange: (value: string) => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  onSave: () => Promise<void> | void;
  isSaving: boolean;
  disabled?: boolean;
  isOwner?: boolean;
}
