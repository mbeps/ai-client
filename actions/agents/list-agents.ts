"use server";

import { desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { workflow, workflowNode } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import type { AgentRow } from "@/types/agent/agent-row";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Agent database row enriched with the count of parent entities linking it as a subagent.
 */
export type AgentRowWithUsage = AgentRow & {
  usedByCount: number;
};

/**
 * Lists all custom Agents owned by the authenticated user, ordered by most recently updated first,
 * and computes `usedByCount` across parent Agents, Projects, and Transform Workflows.
 *
 * @returns Result wrapping an array of `AgentRowWithUsage`.
 */
export const listAgents = defineAction(
  async (): Promise<Result<AgentRowWithUsage[], CommonError>> => {
    const session = await requireSession();

    const [agentRows, projectRefs, workflowRefs, workflowNodeRefs] =
      await Promise.all([
        db
          .select()
          .from(agent)
          .where(eq(agent.userId, session.user.id))
          .orderBy(desc(agent.updatedAt)),
        db
          .select({ subagentIds: project.subagentIds })
          .from(project)
          .where(eq(project.userId, session.user.id)),
        db
          .select({ subagentIds: workflow.subagentIds })
          .from(workflow)
          .where(eq(workflow.userId, session.user.id)),
        db
          .select({ data: workflowNode.data })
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
      const data = node.data as {
        agentId?: unknown;
        subagentIds?: unknown;
      } | null;
      if (typeof data?.agentId === "string" && data.agentId.length > 0) {
        addUsage(data.agentId);
      }
      if (Array.isArray(data?.subagentIds)) {
        for (const subId of data.subagentIds) {
          if (typeof subId === "string" && subId.length > 0) {
            addUsage(subId);
          }
        }
      }
    }

    return ok(
      agentRows.map((row) => ({
        ...row,
        usedByCount: usageCounts.get(row.id) ?? 0,
      })),
    );
  },
);
