/**
 * Properties for rendering an individual subagent execution trace step.
 */
export interface SubagentTraceStepProps {
  toolCallId: string;
  role: string;
  agentId?: string;
  agentName?: string;
  taskBrief: string;
  inputData?: string;
  result?: unknown;
  state: "running" | "done" | "error" | "denied";
  messageId?: string;
  chatId?: string;
  onOpenScratchpad?: (messageId: string, chatId?: string) => void;
  onOpenSubagent?: (
    toolCallId: string,
    meta?: { messageId?: string; chatId?: string; label?: string },
  ) => void;
  isActiveSubagent?: boolean;
}
