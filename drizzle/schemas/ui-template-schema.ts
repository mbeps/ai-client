import {
  boolean,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";

/**
 * Stores user-saved reusable `@json-render` Interactive UI templates.
 * Each template has a unique slug per user, normalized standalone JSON spec,
 * and default state object defining the template's parameter contract.
 *
 * @author Maruf Bepary
 */
export const uiTemplate = pgTable(
  "ui_template",
  {
    id: entityIdColumn(),
    userId: userForeignKeyColumn(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    spec: text("spec").notNull(),
    defaultState: jsonb("default_state")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastUsedAt: timestamp("last_used_at"),
    ...timestampColumns(),
  },
  (table) => [
    uniqueIndex("ui_template_user_id_name_idx").on(table.userId, table.name),
  ],
);
