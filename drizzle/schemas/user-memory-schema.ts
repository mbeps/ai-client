import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { project } from "@/drizzle/schemas/project-schema";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores atomic text memories, facts, and preferences associated with a user,
 * optionally scoped to a specific project (CASCADE DELETE).
 * Used for ambient background retrieval into system prompts and explicit tool persistence.
 *
 * @author Maruf Bepary
 */
export const userMemory = pgTable(
  "user_memory",
  {
    id: entityIdColumn(),
    userId: userForeignKeyColumn(),
    projectId: text("project_id").references(() => project.id, {
      onDelete: "cascade",
    }),
    content: text("content").notNull(),
    ...timestampColumns(),
  },
  (table) => [
    index("user_memory_user_id_updated_at_idx").on(
      table.userId,
      table.updatedAt.desc(),
    ),
    index("user_memory_project_id_updated_at_idx").on(
      table.projectId,
      table.updatedAt.desc(),
    ),
    // Two partial unique indexes because PostgreSQL treats NULL != NULL in standard unique indexes.
    uniqueIndex("user_memory_user_global_lower_content_idx")
      .on(table.userId, sql`lower(${table.content})`)
      .where(sql`${table.projectId} IS NULL`),
    uniqueIndex("user_memory_user_project_lower_content_idx")
      .on(table.userId, table.projectId, sql`lower(${table.content})`)
      .where(sql`${table.projectId} IS NOT NULL`),
  ],
);
