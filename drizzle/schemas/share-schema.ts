import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { ROLES } from "@/config/permissions";
import { agent } from "@/drizzle/schemas/agent-schema";
import { user } from "@/drizzle/schemas/auth-schema";
import { chat } from "@/drizzle/schemas/chat-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import {
  entityIdColumn,
  timestampColumns,
} from "@/drizzle/schemas/schema-helpers";
import { skill } from "@/drizzle/schemas/skill-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";

const ROLE_SQL_LIST = sql.raw(ROLES.map((role) => `'${role}'`).join(", "));

/**
 * Builds a grant table for one resource kind. The owner is never stored: it is `resource.userId`.
 * (resourceId, granteeId) is the key, so every other column depends on the whole key (BCNF).
 * Both foreign keys cascade, so deleting a resource or a user removes grants with no sweeper.
 */
function shareTable(name: string, resourceId: () => AnyPgColumn) {
  return pgTable(
    name,
    {
      id: entityIdColumn(),
      resourceId: text("resource_id")
        .notNull()
        .references(resourceId, { onDelete: "cascade" }),
      granteeId: text("grantee_id")
        .notNull()
        .references(() => user.id, { onDelete: "cascade" }),
      role: text("role", { enum: ROLES }).notNull(),
      ...timestampColumns(),
    },
    (table) => [
      uniqueIndex(`${name}_resource_grantee_idx`).on(
        table.resourceId,
        table.granteeId,
      ),
      index(`${name}_grantee_idx`).on(table.granteeId),
      check(`${name}_role_check`, sql`${table.role} in (${ROLE_SQL_LIST})`),
    ],
  );
}

export const chatShare = shareTable("chat_share", () => chat.id);
export const projectShare = shareTable("project_share", () => project.id);
export const agentShare = shareTable("agent_share", () => agent.id);
export const knowledgebaseShare = shareTable(
  "knowledgebase_share",
  () => knowledgebase.id,
);
export const workflowShare = shareTable("workflow_share", () => workflow.id);
export const promptShare = shareTable("prompt_share", () => prompt.id);
export const skillShare = shareTable("skill_share", () => skill.id);
