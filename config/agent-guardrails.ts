/**
 * Controls how a delegated Layer-2 subagent can interact with the shared scratchpad.
 */
export type ScratchpadAccessMode = "read_write" | "read_only" | "none";

/**
 * Execution guardrails governing a Layer-2 delegated subagent run.
 */
export interface AgentGuardrails {
  maxSteps: number;
  scratchpadAccess: ScratchpadAccessMode;
  isolateTools: boolean;
}

/**
 * Default execution guardrails applied to newly created user agents.
 */
export const DEFAULT_AGENT_GUARDRAILS: AgentGuardrails = {
  maxSteps: 10,
  scratchpadAccess: "read_write",
  isolateTools: true,
};
