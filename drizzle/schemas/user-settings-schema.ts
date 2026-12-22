import { boolean, index, pgTable, text } from "drizzle-orm/pg-core";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { user } from "@/drizzle/schemas/auth-schema";
import {
  entityIdColumn,
  timestampColumns,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores application-wide user preferences and settings.
 * One-to-one with user (CASCADE DELETE); globalSystemPrompt prepends all AI interactions.
 * Enables users to define a baseline system instruction that applies across all projects and assistants.
 *
 */
export const userSettings = pgTable(
  "user_settings",
  {
    id: entityIdColumn(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    globalSystemPrompt: text("global_system_prompt"),
    defaultChatModelId: text("default_chat_model_id").references(
      () => aiModel.id,
      { onDelete: "set null" },
    ),
    defaultEmbeddingModelId: text("default_embedding_model_id").references(
      () => aiModel.id,
      { onDelete: "set null" },
    ),
    defaultKbModelId: text("default_kb_model_id").references(() => aiModel.id, {
      onDelete: "set null",
    }),
    defaultOcrModelId: text("default_ocr_model_id").references(
      () => aiModel.id,
      { onDelete: "set null" },
    ),
    memoryEnabled: boolean("memory_enabled").notNull().default(true),
    defaultAutoApprove: boolean("default_auto_approve")
      .notNull()
      .default(false),
    internalToolApprovals: text("internal_tool_approvals"),
    ...timestampColumns(),
  },
  (table) => [
    index("user_settings_default_chat_model_id_idx").on(
      table.defaultChatModelId,
    ),
    index("user_settings_default_embedding_model_id_idx").on(
      table.defaultEmbeddingModelId,
    ),
    index("user_settings_default_kb_model_id_idx").on(table.defaultKbModelId),
    index("user_settings_default_ocr_model_id_idx").on(table.defaultOcrModelId),
  ],
);
