/** Params for {@link useWorkflowRunDialog}. */
export interface UseWorkflowRunDialogParams {
  workflowId: string;
  requiresFileUpload: boolean;
  handleApiError: (err: unknown, fallbackMessage?: string) => boolean;
}
