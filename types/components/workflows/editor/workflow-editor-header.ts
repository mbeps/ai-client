/** Props for {@link WorkflowEditorHeader}. */
export interface WorkflowEditorHeaderProps {
  isNew: boolean;
  name: string;
  nodeCount: number;
  runDialogOpen: boolean;
  onRunDialogOpenChange: (open: boolean) => void;
  requiresFileUpload: boolean;
  runFiles: File[];
  onRunFilesChange: (files: File[]) => void;
  initialInputJson: string;
  onInitialInputJsonChange: (value: string) => void;
  dryRun: boolean;
  onDryRunChange: (dryRun: boolean) => void;
  onStartRun: () => Promise<void> | void;
  isStartingRun: boolean;
  disabledRun: boolean;
  onSave: () => Promise<void> | void;
  isSaving: boolean;
  disabledSave: boolean;
}
