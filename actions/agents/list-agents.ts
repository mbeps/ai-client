"use server";

import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { listSharedRows } from "@/lib/permissions/list-shared-rows";
import { ok } from "@/lib/result/ok";
import type { AgentRowWithUsage } from "@/types/actions/agents/list-agents";
import type { AgentRow } from "@/types/agent/agent-row";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Lists all custom Agents owned by or shared with the authenticated user,
 * ordered by most recently updated first, and computes `usedByCount` across
 * the user's parent Agents, Projects, and Transform Workflows.
 *
 * @returns Result wrapping an array of `AgentRowWithUsage`.
 */
export const listAgents = defineAction(
  async (): Promise<Result<AgentRowWithUsage[], CommonError>> => {
    const session = await requireSession();

    const [agentRows, sharedRows, projectRefs, workflowRefs, workflowNodeRefs] =
      await Promise.all([
        db
          .select()
          .from(agent)
          .where(eq(agent.userId, session.user.id))
          .orderBy(desc(agent.updatedAt)),
        listSharedRows("agent", session.user.id),
        db
          .select({ subagentIds: project.subagentIds })
          .from(project)
          .where(eq(project.userId, session.user.id)),
        db
          .select({ subagentIds: workflow.subagentIds })
          .from(workflow)
          .where(eq(workflow.userId, session.user.id)),
        db
          .select({
            subagentIds: sql<unknown>`${workflowNode.data}->'subagentIds'`,
          })
          .from(workflowNode)
          .innerJoin(workflow, eq(workflowNode.workflowId, workflow.id))
          .where(eq(workflow.userId, session.user.id)),
      ]);

    const usageCounts = new Map<string, number>();
    const addUsage = (id: string) => {
      usageCounts.set(id, (usageCounts.get(id) ?? 0) + 1);
    };
    const countRefs = (lists: { subagentIds: string[] }[]) => {
      for (const entry of lists) {
        for (const subId of entry.subagentIds) {
          addUsage(subId);
        }
      }
    };

    countRefs(agentRows);
    countRefs(projectRefs);
    countRefs(workflowRefs);

    for (const node of workflowNodeRefs) {
      if (Array.isArray(node.subagentIds)) {
        for (const subId of node.subagentIds) {
          if (typeof subId === "string" && subId.length > 0) {
            addUsage(subId);
          }
        }
      }
    }

    const combined: AgentRowWithUsage[] = [
      ...agentRows.map((row) => ({
        ...row,
        usedByCount: usageCounts.get(row.id) ?? 0,
      })),
      ...sharedRows.map(({ entity, access }) => {
        const row = entity as unknown as AgentRow;
        return {
          ...row,
          access,
          usedByCount: 0,
        };
      }),
    ].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    return ok(combined);
  },
);
