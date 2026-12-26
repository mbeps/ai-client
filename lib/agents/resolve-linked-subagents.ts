import { and, inArray } from "drizzle-orm";
import {
  getBuiltInAgentById,
  isBuiltInAgentId,
  isLinkableBuiltInAgentId,
} from "@/config/built-in-agents";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { mapAgentRowToEntity } from "@/lib/agents/map-agent-row";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import type { Agent } from "@/types/agent/agent";
import type { AgentRow } from "@/types/agent/agent-row";

export { mapAgentRowToEntity };

/**
 * Resolves a list of linked subagent IDs (built-in or user-owned custom agents)
 * into full `Agent` entities in the original order.
 *
 * @param userId - Authenticated user ID for custom agent ownership filtering
 * @param targetIds - Linked subagent IDs to resolve
 * @returns Resolved `Agent` entities
 * @author Maruf Bepary
 */
export async function resolveLinkedSubagents(
  userId: string,
  targetIds: readonly string[],
  options?: { allowUnlinkable?: boolean },
): Promise<Agent[]> {
  if (targetIds.length === 0) {
    return [];
  }

  const uniqueTargetIds = [...new Set(targetIds)];
  const allowUnlinkable = options?.allowUnlinkable === true;
  const builtInMap = new Map<string, Agent>();
  const customIds: string[] = [];

  for (const id of uniqueTargetIds) {
    if (isBuiltInAgentId(id)) {
      if (allowUnlinkable || isLinkableBuiltInAgentId(id)) {
        builtInMap.set(id, getBuiltInAgentById(id)!);
      }
    } else {
      customIds.push(id);
    }
  }

  const customMap = new Map<string, Agent>();
  if (customIds.length > 0) {
    const rows = (await db
      .select()
      .from(agent)
      .where(
        and(
          inArray(agent.id, customIds),
          accessibleWhere("agent", userId, "use"),
        ),
      )) as AgentRow[];
    for (const row of rows) {
      const entity = mapAgentRowToEntity(row);
      if (allowUnlinkable || !entity.isOrchestrator) {
        customMap.set(row.id, entity);
      }
    }
  }

  return uniqueTargetIds
    .map((id) => builtInMap.get(id) ?? customMap.get(id))
    .filter((a): a is Agent => Boolean(a));
}
