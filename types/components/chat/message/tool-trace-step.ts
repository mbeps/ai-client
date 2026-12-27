/**
 * Properties for rendering an individual tool execution trace step.
 */
export interface ToolTraceStepProps {
  toolCallId: string;
  toolName: string;
  serverName?: string;
  isMcp: boolean;
  args: unknown;
  result?: unknown;
  state: "running" | "done" | "error" | "denied";
}
