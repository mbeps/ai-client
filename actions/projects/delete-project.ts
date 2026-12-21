"use server";

import { and, eq } from "drizzle-orm";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/arrayOverlapsSql";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/removeIdsFromArraySql";
import { deleteEntityFactory } from "@/lib/factories/delete-entity-factory";

/**
 * Deletes one or more projects and atomically unbinds them from skills and
 * prompts for the authenticated user within a single transaction. Chats are
 * unbound by the `chat.project_id` `ON DELETE SET NULL` foreign key.
 * Runs on server only — never call from client components.
 *
 * @param idOrIds - UUID or array of UUIDs of the projects to delete; must be owned by the authenticated user.
 * @returns Object with the number of projects successfully deleted.
 * @see createProject to create a new project.
 * @see updateProject to modify an existing project.
 * @author Maruf Bepary
 */
export const deleteProject = deleteEntityFactory({
  table: project,
  onDeleteTx: async (tx, userId, deletedIds) => {
    await Promise.all([
      tx
        .update(skill)
        .set({
          projectIds: removeIdsFromArraySql(skill.projectIds, deletedIds),
        })
        .where(
          and(
            eq(skill.userId, userId),
            arrayOverlapsSql(skill.projectIds, deletedIds),
          ),
        ),
      tx
        .update(prompt)
        .set({
          projectIds: removeIdsFromArraySql(prompt.projectIds, deletedIds),
        })
        .where(
          and(
            eq(prompt.userId, userId),
            arrayOverlapsSql(prompt.projectIds, deletedIds),
          ),
        ),
    ]);
  },
});
