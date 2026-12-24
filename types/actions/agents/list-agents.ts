import type { AgentRow } from "@/types/agent/agent-row";

/**
 * Agent database row enriched with the count of parent entities linking it as a subagent.
 */
export type AgentRowWithUsage = AgentRow & {
  usedByCount: number;
};
