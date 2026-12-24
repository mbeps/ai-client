export interface DynamicUIBlockProps {
  rawSpec: string;
  isStreaming?: boolean;
  isUnclosed?: boolean;
  uiSnapshots?: Record<string, string>;
  hideSaveButton?: boolean;
  bindWorkflowGateStore?: boolean;
  className?: string;
}
