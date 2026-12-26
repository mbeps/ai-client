import type { ToolSet } from "ai";
import type { Attachment } from "@/types/db/chat-schema";

/** Parameters for `applyDownloadFallbackIfMutated`. */
export interface ApplyDownloadFallbackParams {
  shouldTry: boolean;
  currentWorkbookPath: string | null;
  stepIndex: number;
  stepName: string;
  userId: string;
  runId: string;
  defaultFilename: string;
  runMcpTools: ToolSet;
  runToolSourceMap: Record<string, string>;
  stepServerNames: Set<string>;
  enforcedTools?: ToolSet;
  approvalMap?: Record<string, "not-applicable" | "user-approval">;
  abortSignal?: AbortSignal;
  currentOutputIds: string[];
  artifact: Record<string, unknown> | null;
  applyPersistedOutput: (
    persisted: { attachmentRow: Attachment; outputAttachmentIds: string[] },
    currentOutputIds: string[],
  ) => {
    currentOutputIds: string[];
    currentRows: Attachment[];
    stepOutputAttachmentId: string;
  };
}
