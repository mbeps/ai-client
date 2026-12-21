/** Minimal AI SDK stream chunk fields consumed by the chat response pipeline. */
export interface StreamChunk {
  type: string;
  text?: string;
  id?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  error?: unknown;
  approvalId?: string;
  isAutomatic?: boolean;
  reason?: unknown;
  signature?: unknown;
  preliminary?: boolean;
  toolCall?: {
    toolCallId: string;
    toolName: string;
    input?: unknown;
  };
}
