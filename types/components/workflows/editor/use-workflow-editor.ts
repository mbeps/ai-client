/** Shared inputs for the workflow editor and its form hook. */
export interface UseWorkflowEditorParams {
  id: string;
  isNew: boolean;
  handleApiError: (err: unknown, fallbackMessage?: string) => boolean;
}
