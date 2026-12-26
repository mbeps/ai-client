/** Props for rendering a streamed or persisted generative UI spec block. */
export interface DynamicUIBlockProps {
  rawSpec: string;
  isStreaming?: boolean;
  isUnclosed?: boolean;
  uiSnapshots?: Record<string, string>;
  hideSaveButton?: boolean;
  bindWorkflowGateStore?: boolean;
  className?: string;
}
