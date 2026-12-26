import type { ToolSet } from "ai";
import type { Attachment } from "@/types/db/chat-schema";
import type { WorkflowStreamEvent } from "@/types/workflows/workflow-stream-event";

/** Parameters for `handleStepArtifactOutput`. */
export interface HandleStepArtifactOutputParams {
  nodeId?: string;
  stepName: string;
  stepIndex: number;
  userId: string;
  runId: string;
  stepArtifact: Record<string, unknown> | null;
  persistedAttachmentIds?: string[];
  hasPersistedSpreadsheet?: boolean;
  stepHasSpreadsheetMutations: boolean;
  activeWorkbookFilePath: string | null;
  currentOutputAttachmentIds: string[];
  currentAttachmentRows: Attachment[];
  runMcpTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  stepServerNames: Set<string>;
  enforcedTools?: ToolSet;
  approvalMap?: Record<string, "not-applicable" | "user-approval">;
  abortSignal?: AbortSignal;
  emit: (data: WorkflowStreamEvent) => Promise<void> | void;
}

/** Return shape of `handleStepArtifactOutput`. */
export interface HandleStepArtifactOutputResult {
  success: boolean;
  stepArtifact: Record<string, unknown> | null;
  stepOutputAttachmentId?: string;
  currentOutputAttachmentIds: string[];
  currentAttachmentRows: Attachment[];
}
