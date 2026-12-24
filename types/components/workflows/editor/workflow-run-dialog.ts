/** Props for {@link WorkflowRunDialog}. */
export interface WorkflowRunDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requiresFileUpload: boolean;
  runFiles: File[];
  onRunFilesChange: (files: File[]) => void;
  initialInputJson: string;
  onInitialInputJsonChange: (value: string) => void;
  dryRun: boolean;
  onDryRunChange: (dryRun: boolean) => void;
  onStartRun: () => Promise<void> | void;
  isStartingRun: boolean;
  disabled?: boolean;
}
