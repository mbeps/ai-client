/** Props for {@link WorkflowBuilderChat}. */
export interface WorkflowBuilderChatProps {
  workflowId: string;
  isNew?: boolean;
  onCreateDraft?: () => Promise<void> | void;
  onBeforeSend?: () => Promise<boolean> | boolean;
  onWorkflowMutated?: () => Promise<void> | void;
}
