import type { ParsedSubagentResult } from "@/types/lib/chat/parse-subagent-parts";

/**
 * Props for rendering the expanded details of a subagent execution step.
 *
 * @author Maruf Bepary
 */
export interface SubagentTraceDetailsProps {
  taskBrief: string;
  inputData?: string;
  result?: unknown;
  parsed: ParsedSubagentResult;
  outputText: string;
  isRunning: boolean;
  canUseScratchpad: boolean;
  messageId?: string;
  chatId?: string;
  onOpenScratchpad: (fileId?: string) => void;
}
