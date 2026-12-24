import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { DEFAULT_AGENT_GUARDRAILS } from "@/config/agent-guardrails";
import {
  entityIdColumn,
  timestampColumns,
  userForeignKeyColumn,
} from "@/drizzle/schemas/schema-helpers";
import { REASONING_EFFORTS } from "@/schemas/providers/provider-registry";
import type { AgentGuardrails } from "@/types/config/agent-guardrails";

/**
 * Stores unified AI Agent personas (replacing legacy assistants and standalone subagents).
 * Any Agent can operate in Direct Chat Mode (Layer 1) or—when `subagentIds` is empty—
 * be linked as a Delegated Leaf Subagent (Layer 2) under an Orchestrator Agent, Project, or Workflow.
 */
export const agent = pgTable(
  "agent",
  {
    id: entityIdColumn(),
    userId: userForeignKeyColumn(),
    name: text("name").notNull(),
    description: text("description"),
    prompt: text("prompt"),
    subagentPrompt: text("subagent_prompt"),
    modelId: text("model_id"),
    reasoningEffort: text("reasoning_effort", { enum: REASONING_EFFORTS }),
    knowledgebaseIds: text("knowledgebase_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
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
    guardrails: jsonb("guardrails")
      .$type<AgentGuardrails>()
      .notNull()
      .default(DEFAULT_AGENT_GUARDRAILS),
    ...timestampColumns(),
  },
  (table) => [
    index("agent_user_id_idx").on(table.userId),
    check(
      "agent_skill_mode_check",
      sql`${table.skillMode} in ('dynamic', 'none', 'specific')`,
    ),
    check(
      "agent_prompt_mode_check",
      sql`${table.promptMode} in ('all', 'none', 'specific')`,
    ),
  ],
);
