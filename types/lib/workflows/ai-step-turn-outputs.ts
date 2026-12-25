import type { ToolCallState } from "@/types/tool/tool-call";

/** Result summary extracted from resumed tool calls and AI SDK step turns. */
export interface StepTurnOutputs {
  stepHasSpreadsheetMutations: boolean;
  activeWorkbookFilePath: string | null;
  stepArtifact: Record<string, unknown> | null;
  persistedAttachmentIds: string[];
  hasPersistedSpreadsheet: boolean;
  toolCalls: ToolCallState[];
}
