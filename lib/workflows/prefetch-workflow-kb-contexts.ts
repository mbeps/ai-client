import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { resolveLinkedSubagents } from "@/lib/agents/resolve-linked-subagents";
import { fetchWorkflowKbContext } from "@/lib/workflows/fetch-workflow-kb-context";
import type { WorkflowNode } from "@/types/workflows/workflow";

/**
 * Builds a stable, order-independent cache key for a set of knowledge base IDs.
 */
export function buildKbSetKey(ids: readonly string[]): string {
  return [...new Set(ids.filter(Boolean))].sort().join(",");
}

/**
 * Pre-computes static knowledge base context strings for the workflow-level KB
 * set and every distinct AI step / linked-agent KB override set so Inngest
 * replays and loop iterations reuse durable step output without re-embedding.
 */
export async function prefetchWorkflowKbContexts(params: {
  ownerId: string;
  actorId?: string;
  workflowRow: {
    id: string;
    name: string;
    description?: string | null;
    globalContext?: string | null;
    knowledgeBaseIds?: string[];
  };
  nodes: WorkflowNode[];
}): Promise<Record<string, string>> {
  const { ownerId, actorId, workflowRow, nodes } = params;
  const candidateSets: string[][] = [workflowRow.knowledgeBaseIds ?? []];
  const agentIds = new Set<string>();

  for (const node of nodes) {
    if (node.data.kind !== "ai_step") continue;
    if (node.data.knowledgeBaseIds && node.data.knowledgeBaseIds.length > 0) {
      candidateSets.push(node.data.knowledgeBaseIds);
    }
    if (node.data.agentId) {
      agentIds.add(node.data.agentId);
    }
  }

  if (agentIds.size > 0) {
    const linkedAgents = await resolveLinkedSubagents(
      ownerId,
      Array.from(agentIds),
      { allowUnlinkable: true },
    );
    const agentById = new Map(linkedAgents.map((a) => [a.id, a]));
    for (const node of nodes) {
      if (node.data.kind !== "ai_step" || !node.data.agentId) continue;
      if (node.data.knowledgeBaseIds && node.data.knowledgeBaseIds.length > 0) {
        continue;
      }
      const agent = agentById.get(node.data.agentId);
      if (agent?.knowledgebaseIds?.length) {
        candidateSets.push(agent.knowledgebaseIds);
      }
    }
  }

  const allUniqueIds = [
    ...new Set(candidateSets.flat().filter((id): id is string => Boolean(id))),
  ];
  if (allUniqueIds.length === 0) return {};

  const readyRows = await db
    .select({ id: knowledgebase.id })
    .from(knowledgebase)
    .where(
      and(
        inArray(knowledgebase.id, allUniqueIds),
        eq(knowledgebase.userId, ownerId),
        eq(knowledgebase.indexStatus, "ready"),
      ),
    );
  const readySet = new Set(readyRows.map((r) => r.id));

  const uniqueReadySets = new Map<string, string[]>();
  for (const ids of candidateSets) {
    const readyIds = ids.filter((id) => readySet.has(id));
    const key = buildKbSetKey(readyIds);
    if (key && !uniqueReadySets.has(key)) {
      uniqueReadySets.set(key, [...new Set(readyIds)].sort());
    }
  }

  if (uniqueReadySets.size === 0) return {};

  const entries = await Promise.all(
    Array.from(uniqueReadySets.entries()).map(async ([key, readyKbIds]) => {
      try {
        const ctx = await fetchWorkflowKbContext({
          userId: ownerId,
          actorId: actorId ?? ownerId,
          workflowRow,
          readyKbIds,
          throwOnError: true,
        });
        return [key, ctx] as const;
      } catch {
        // Omit transient failures so `loadWorkflowContext` retries on step execution.
        return null;
      }
    }),
  );

  return Object.fromEntries(
    entries.filter(
      (entry): entry is readonly [string, string] => entry !== null,
    ),
  );
}
