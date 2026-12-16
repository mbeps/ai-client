import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores provider models discovered from `/v1/models` or added manually by users.
 * Many-to-one with aiProvider and user (both CASCADE DELETE).
 * modelType controls usage scope: chat, embedding, or both.
 */
export const aiModel = pgTable(
  "ai_model",
  {
    id: entityIdColumn(),
    providerId: text("provider_id")
      .notNull()
      .references(() => aiProvider.id, { onDelete: "cascade" }),
    userId: userForeignKeyColumn(),
    modelId: text("model_id").notNull(),
    label: text("label").notNull(),
    modelType: text("model_type").notNull().default("chat"),
    contextWindow: integer("context_window").notNull().default(128000),
    embeddingDimensions: integer("embedding_dimensions"),
    capTools: boolean("cap_tools").notNull().default(false),
    capVision: boolean("cap_vision").notNull().default(false),
    capReasoning: boolean("cap_reasoning").notNull().default(false),
    capStructuredOutput: boolean("cap_structured_output")
      .notNull()
      .default(false),
    reasoningEffortFormat: text("reasoning_effort_format")
      .notNull()
      .default("none"),
    modelOptions: text("model_options"),
    isManuallyAdded: boolean("is_manually_added").notNull().default(false),
    isEnabled: boolean("is_enabled").notNull().default(true),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "ai_model_model_type_check",
      sql`${table.modelType} in ('chat', 'embedding', 'both')`,
    ),
    check(
      "ai_model_reasoning_effort_format_check",
      sql`${table.reasoningEffortFormat} in ('none', 'openai', 'openrouter', 'anthropic')`,
    ),
    check("ai_model_context_window_check", sql`${table.contextWindow} > 0`),
    check(
      "ai_model_embedding_dimensions_check",
      sql`${table.embeddingDimensions} is null or ${table.embeddingDimensions} > 0`,
    ),
    index("ai_model_user_id_model_type_idx").on(table.userId, table.modelType),
    uniqueIndex("ai_model_provider_id_model_id_idx").on(
      table.providerId,
      table.modelId,
    ),
  ],
);
