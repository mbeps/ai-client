import type { ScratchpadAccessMode } from "@/types/config/agent-guardrails";

/**
 * Represents scratchpad tool context.
 *
 * @author Maruf Bepary
 */
export interface ScratchpadToolContext {
  chatId: string;
  messageId: string;
  workerRole: string;
  scratchpadAccess?: ScratchpadAccessMode;
}
