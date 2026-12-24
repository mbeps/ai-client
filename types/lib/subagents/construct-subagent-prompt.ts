import type { Agent } from "@/types/agent/agent";
import type { ScratchpadAccessMode } from "@/types/config/agent-guardrails";

/**
 * Metadata passed when constructing a Layer-2 delegated subagent system prompt.
 *
 * @author Maruf Bepary
 */
export interface SubagentExecutionMetadata {
  isSubagent: true;
  agentRole: string;
  agent?: Agent;
  scratchpadAccess?: ScratchpadAccessMode;
  scratchpadFiles?: string[];
  preloadedSkillInstructions?: string[];
}
