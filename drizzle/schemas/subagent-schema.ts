import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { chat } from "@/drizzle/schemas/chat-schema";
import {
  entityIdColumn,
  timestampColumns,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores intermediate scratchpad files written and shared by subagents
 * during a chat execution turn.
 *
 * Scoped to a specific chat session and assistant message turn.
 * Automatically cascade-deleted when the parent chat is deleted.
 * Note: messageId omits a database-level FK to allow subagents to write intermediate
 * blackboard files in real time before the assistant message row is persisted.
 *
 * @author Maruf Bepary
 */
export const subagentScratchpad = pgTable(
  "subagent_scratchpad",
  {
    id: entityIdColumn(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    filePath: text("file_path").notNull(),
    content: text("content").notNull(),
    writtenByRole: text("written_by_role").notNull(),
    version: integer("version").default(1).notNull(),
    ...timestampColumns(),
  },
  (table) => [
    uniqueIndex("subagent_scratchpad_msg_filepath_idx").on(
      table.messageId,
      table.filePath,
    ),
    index("subagent_scratchpad_chat_msg_idx").on(table.chatId, table.messageId),
    check("subagent_scratchpad_version_check", sql`${table.version} >= 1`),
  ],
);
