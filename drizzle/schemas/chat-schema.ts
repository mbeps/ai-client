import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "@/drizzle/schemas/auth-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import {
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";
import { workflow, workflowRun } from "@/drizzle/schemas/workflow-schema";

/**
 * Stores chat sessions scoped to users, optional projects, and optional assistants.
 * Links messages via chatId; supports many-to-one with user (CASCADE DELETE).
 * currentLeafId tracks the active message in branching conversation trees.
 *
 */
export const chat = pgTable(
  "chat",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    userId: userForeignKeyColumn(),
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    agentId: text("agent_id"),
    knowledgebaseId: text("knowledgebase_id").references(
      () => knowledgebase.id,
      {
        onDelete: "set null",
      },
    ),
    workflowId: text("workflow_id").references(() => workflow.id, {
      onDelete: "cascade",
    }),
    currentLeafId: text("current_leaf_id"),
    forkedFromChatId: text("forked_from_chat_id").references(
      (): AnyPgColumn => chat.id,
      { onDelete: "set null" },
    ),
    forkedFromMessageId: text("forked_from_message_id"),
    forkPointMessageId: text("fork_point_message_id"),
    forkGroupId: text("fork_group_id"),
    ...timestampColumns(),
  },
  (table) => [
    index("chat_project_id_idx").on(table.projectId),
    index("chat_knowledgebase_id_idx").on(table.knowledgebaseId),
    index("chat_agent_id_idx").on(table.agentId),
    index("chat_workflow_id_idx").on(table.workflowId),
    index("chat_forked_from_chat_id_idx").on(table.forkedFromChatId),
    index("chat_fork_group_id_idx").on(table.forkGroupId),
    index("chat_user_id_workflow_id_updated_at_idx").on(
      table.userId,
      table.workflowId,
      table.updatedAt.desc(),
    ),
  ],
);

/**
 * Stores individual messages within a chat, organised into branching tree via parentId.
 * Many-to-one with chat (CASCADE DELETE); no DB-level foreign key on parentId to avoid cascading issues with self-referential trees.
 * Tree traversal and branch logic handled at the application layer (see message-bubble.tsx for rendering).
 * role enum: 'user', 'assistant', 'system'; metadata stores JSON tool calls and reasoning tokens.
 *
 */
export const message = pgTable(
  "message",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    role: text("role").$type<"user" | "assistant" | "system">().notNull(),
    content: text("content").notNull(),
    // No DB-level FK on parentId — self-referential cycles cause issues with cascade order.
    // Tree traversal (parentId/childrenIds) is handled at the application layer.
    parentId: text("parent_id"),
    metadata: text("metadata"),
    // Who wrote a user message in a shared chat; null means the chat owner (legacy rows) or a deleted user.
    authorUserId: text("author_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    ...timestampColumns(),
  },
  (table) => [
    index("message_chat_id_created_at_idx").on(table.chatId, table.createdAt),
    index("message_author_user_id_idx")
      .on(table.authorUserId)
      .where(sql`${table.authorUserId} is not null`),
    check(
      "message_role_check",
      sql`${table.role} in ('user', 'assistant', 'system')`,
    ),
  ],
);

/**
 * Stores uploaded files (images, PDFs, text, spreadsheets) linked to messages.
 * Many-to-one with message and user (both CASCADE DELETE); key is UNIQUE and points to S3 object path.
 * MIME type and size metadata enable validation and rendering in chat UI; name preserves original filename.
 *
 */
export const attachment = pgTable(
  "attachment",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id").references(() => message.id, {
      onDelete: "cascade",
    }),
    workflowRunId: text("workflow_run_id").references(() => workflowRun.id, {
      onDelete: "cascade",
    }),
    userId: userForeignKeyColumn(),
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    key: text("key").notNull(),
    extractedText: text("extracted_text"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("attachment_message_id_idx").on(table.messageId),
    index("attachment_workflow_run_id_idx").on(table.workflowRunId),
    index("attachment_user_id_idx").on(table.userId),
    index("attachment_key_idx").on(table.key),
    check("attachment_size_check", sql`${table.size} >= 0`),
  ],
);
