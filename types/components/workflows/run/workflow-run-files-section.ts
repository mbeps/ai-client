/** Props for {@link WorkflowRunFilesSection}. */
export interface WorkflowRunFilesSectionProps {
  inputAttachmentIds?: string[];
  outputAttachmentIds?: string[];
  attachmentMeta: Record<string, { url: string; name: string }>;
}
