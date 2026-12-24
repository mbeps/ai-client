import type { AgentGuardrails } from "@/types/config/agent-guardrails";

/**
 * Default execution guardrails applied to newly created user agents.
 */
export const DEFAULT_AGENT_GUARDRAILS: AgentGuardrails = {
  maxSteps: 10,
  scratchpadAccess: "read_write",
  isolateTools: true,
};
