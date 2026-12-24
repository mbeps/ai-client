/**
 * Options for listing user chats.
 */
export interface ListChatsOptions {
  /** Whether to include workflow-scoped builder chats (`workflowId IS NOT NULL`). Defaults to `false`. */
  includeWorkflowChats?: boolean;
}
