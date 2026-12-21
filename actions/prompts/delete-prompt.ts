"use server";

import { and, eq } from "drizzle-orm";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/arrayOverlapsSql";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/removeIdsFromArraySql";
import { deleteEntityFactory } from "@/lib/factories/delete-entity-factory";

/**
 * Deletes one or more slash-command shortcuts (prompts) by ID, verifying ownership
 * by the authenticated user and atomically unbinding agent and project `promptIds`.
 *
 * @param idOrIds - UUID or array of UUIDs of the prompts to delete; must be owned by the authenticated user.
 * @returns Object with the number of prompts successfully deleted.
 * @see listPrompts for viewing all prompts
 * @author Maruf Bepary
 */
export const deletePrompt = deleteEntityFactory({
  table: prompt,
  onDeleteTx: async (tx, userId, deletedIds) => {
    await Promise.all([
      tx
        .update(agent)
        .set({ promptIds: removeIdsFromArraySql(agent.promptIds, deletedIds) })
        .where(
          and(
            eq(agent.userId, userId),
            arrayOverlapsSql(agent.promptIds, deletedIds),
          ),
        ),
      tx
        .update(project)
        .set({
          promptIds: removeIdsFromArraySql(project.promptIds, deletedIds),
        })
        .where(
          and(
            eq(project.userId, userId),
            arrayOverlapsSql(project.promptIds, deletedIds),
          ),
        ),
    ]);
  },
});
