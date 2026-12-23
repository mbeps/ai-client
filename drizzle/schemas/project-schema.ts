import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text } from "drizzle-orm/pg-core";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores user-created projects that act as scopes for grouping chats and sharing system prompts across conversations.
 * Many-to-one with user (CASCADE DELETE); globalPrompt is prepended to AI calls for chats in this project.
 * Auto-generated UUID primary key.
 *
 */
export const project = pgTable(
  "project",
  {
    id: entityIdColumn(),
    userId: userForeignKeyColumn(),
    name: text("name").notNull(),
    description: text("description"),
    globalPrompt: text("global_prompt"),
    tools: text("tools").array(),
    skillMode: text("skill_mode", { enum: ["dynamic", "none", "specific"] })
      .notNull()
      .default("dynamic"),
    skillIds: text("skill_ids").array().notNull().default(sql`'{}'::text[]`),
    promptMode: text("prompt_mode", { enum: ["all", "none", "specific"] })
      .notNull()
      .default("all"),
    promptIds: text("prompt_ids").array().notNull().default(sql`'{}'::text[]`),
    subagentIds: text("subagent_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    memoryEnabled: boolean("memory_enabled").notNull().default(true),
    autoSaveMemory: boolean("auto_save_memory").notNull().default(true),
    knowledgebaseId: text("knowledgebase_id").references(
      () => knowledgebase.id,
      {
        onDelete: "set null",
      },
    ),
    ...timestampColumns(),
  },
  (table) => [
    index("project_user_id_idx").on(table.userId),
    index("project_knowledgebase_id_idx").on(table.knowledgebaseId),
    check(
      "project_skill_mode_check",
      sql`${table.skillMode} in ('dynamic', 'none', 'specific')`,
    ),
    check(
      "project_prompt_mode_check",
      sql`${table.promptMode} in ('all', 'none', 'specific')`,
    ),
  ],
);
