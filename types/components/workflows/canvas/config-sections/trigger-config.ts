import type {
  ManualTriggerNodeData,
  ScheduleTriggerNodeData,
  WebhookTriggerNodeData,
} from "@/types/workflows/workflow";

/** Props for {@link TriggerConfig}. */
export interface TriggerConfigProps {
  workflowId: string;
  webhookSecret?: string | null;
  requiresFileUpload?: boolean;
  onRequiresFileUploadChange?: (requires: boolean) => void;
  data:
    | ManualTriggerNodeData
    | WebhookTriggerNodeData
    | ScheduleTriggerNodeData;
  onChange: (
    updates:
      | Partial<ManualTriggerNodeData>
      | Partial<WebhookTriggerNodeData>
      | Partial<ScheduleTriggerNodeData>,
  ) => void;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
}
