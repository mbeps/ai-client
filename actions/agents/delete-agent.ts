"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { isBuiltInAgentId } from "@/config/built-in-agents";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { chat } from "@/drizzle/schemas/chat-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { acquireSubagentLinkLock } from "@/lib/agents/validate-subagent-links";
import { requireSession } from "@/lib/auth/require-session";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/arrayOverlapsSql";
import { clearWorkflowNodeAgentId } from "@/lib/db/unbind-array-refs/clearWorkflowNodeAgentId";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/removeIdsFromArraySql";
import { unbindWorkflowNodeJsonArray } from "@/lib/db/unbind-array-refs/unbindWorkflowNodeJsonArray";
import { whereOwner } from "@/lib/db/where-owner";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "agent"]);

/**
 * Deletes one or more custom Agents owned by the authenticated user and atomically
 * unbinds all references from chats, parent agents, projects, transform workflows, skills, and prompts.
 *
 * @param idOrIds - Single agent UUID or array of agent UUIDs to delete.
 * @returns Result wrapping `{ deletedCount }`.
 */
export const deleteAgent = defineAction(
  async (
    idOrIds: string | string[],
  ): Promise<Result<{ deletedCount: number }, CommonError>> => {
    const session = await requireSession();
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];

    if (ids.length === 0) {
      return ok({ deletedCount: 0 });
    }

    if (ids.some((id) => isBuiltInAgentId(id))) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Built-in agents cannot be deleted",
      });
    }

    const parsedIds = z.array(z.uuid()).max(100).safeParse(ids);
    if (!parsedIds.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid agent IDs",
      });
    }
    const uniqueIds = [...new Set(parsedIds.data)];

    const deletedCount = await db.transaction(async (tx) => {
      await acquireSubagentLinkLock(tx, session.user.id);

      const deleted = await tx
        .delete(agent)
        .where(whereOwner(agent, uniqueIds, session.user.id))
        .returning({ id: agent.id });

      if (deleted.length === 0) {
        return 0;
      }

      const deletedIds = deleted.map((row) => row.id);

      await Promise.all([
        tx
          .update(chat)
          .set({ agentId: null })
          .where(
            and(
              eq(chat.userId, session.user.id),
              inArray(chat.agentId, deletedIds),
            ),
          ),
        tx
          .update(agent)
          .set({
            subagentIds: removeIdsFromArraySql(agent.subagentIds, deletedIds),
          })
          .where(
            and(
              eq(agent.userId, session.user.id),
              arrayOverlapsSql(agent.subagentIds, deletedIds),
            ),
          ),
        tx
          .update(project)
          .set({
            subagentIds: removeIdsFromArraySql(project.subagentIds, deletedIds),
          })
          .where(
            and(
              eq(project.userId, session.user.id),
              arrayOverlapsSql(project.subagentIds, deletedIds),
            ),
          ),
        tx
          .update(workflow)
          .set({
            subagentIds: removeIdsFromArraySql(
              workflow.subagentIds,
              deletedIds,
            ),
          })
          .where(
            and(
              eq(workflow.userId, session.user.id),
              arrayOverlapsSql(workflow.subagentIds, deletedIds),
            ),
          ),
        tx
          .update(skill)
          .set({
            agentIds: removeIdsFromArraySql(skill.agentIds, deletedIds),
          })
          .where(
            and(
              eq(skill.userId, session.user.id),
              arrayOverlapsSql(skill.agentIds, deletedIds),
            ),
          ),
        tx
          .update(prompt)
          .set({
            agentIds: removeIdsFromArraySql(prompt.agentIds, deletedIds),
          })
          .where(
            and(
              eq(prompt.userId, session.user.id),
              arrayOverlapsSql(prompt.agentIds, deletedIds),
            ),
          ),
        clearWorkflowNodeAgentId(tx, session.user.id, deletedIds),
        unbindWorkflowNodeJsonArray(
          tx,
          session.user.id,
          "subagentIds",
          deletedIds,
        ),
      ]);

      return deleted.length;
    });

    if (deletedCount === 0) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    log.info("Deleted Agents (count: {deletedCount})", {
      deletedCount,
      userId: session.user.id,
    });

    return ok({ deletedCount });
  },
  { allowWhenStorageFull: true },
);
