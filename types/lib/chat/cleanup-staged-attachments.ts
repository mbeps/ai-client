/** Parameters for linking staged attachments to an existing assistant message or deleting them. */
export interface ReconcileStagedAttachmentsParams {
  userId?: string;
  chatId: string;
  userMessageId?: string;
  assistantMessageId?: string;
  stagedAttachmentIds: readonly string[];
  stagedAttachmentKeys: readonly string[];
}
