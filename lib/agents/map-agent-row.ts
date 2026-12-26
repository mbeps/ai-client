import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import type { AgentRowWithUsage } from "@/types/actions/agents/list-agents";
import type { Agent } from "@/types/agent/agent";
import type { AgentRow } from "@/types/agent/agent-row";

/**
 * Maps a raw `agent` database row (or usage-augmented API row) into a
 * normalized `Agent` domain entity. Zero DB/Node imports so it stays safe in
 * client bundles.
 *
 * @param row - Raw database row from `agent` table or `listAgents` result.
 * @returns Normalized `Agent` entity.
 */
export function mapAgentRowToEntity(row: AgentRow | AgentRowWithUsage): Agent {
  const subagentIds = row.subagentIds ?? [];
  const hasUsage = "usedByCount" in row;
  const access = "access" in row ? row.access : undefined;

  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description ?? "",
    prompt: row.prompt ?? "",
    subagentPrompt: row.subagentPrompt ?? "",
    modelId: row.modelId ?? null,
    reasoningEffort: row.reasoningEffort ?? null,
    knowledgebaseIds: row.knowledgebaseIds ?? [],
    tools: row.tools ?? [],
    skillMode: row.skillMode ?? "dynamic",
    skillIds: row.skillIds ?? [],
    promptMode: row.promptMode ?? "all",
    promptIds: row.promptIds ?? [],
    subagentIds,
    guardrails: row.guardrails ?? DEFAULT_AGENT_GUARDRAILS,
    isBuiltIn: false,
    isOrchestrator: subagentIds.length > 0,
    ...(hasUsage ? { usedByCount: row.usedByCount ?? 0 } : {}),
    ...(access ? { access } : {}),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}
