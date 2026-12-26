"use server";

import { sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { chat } from "@/drizzle/schemas/chat-schema";
import { mcpServer } from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { DataTransferSection } from "@/types/schemas/data-transfer/data-transfer";

/**
 * Coerces a raw SQL count value to a finite number, defaulting to 0.
 */
function toCount(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Returns lightweight SQL row counts per exportable section for the authenticated user.
 * Workflow-internal chats (`workflowId IS NOT NULL`) are excluded from the chat count.
 * Collapses all 11 section counts into 1 scalar-subquery SELECT to avoid exhausting the DB pool.
 */
export const getExportCounts = defineAction(
  async (): Promise<
    Result<Record<DataTransferSection, number>, CommonError>
  > => {
    const session = await requireSession();
    const userId = session.user.id;

    const [row] = await db
      .select({
        settings: sql<string>`(select count(*) from ${userSettings} where ${userSettings.userId} = ${userId})`,
        providers: sql<string>`(select count(*) from ${aiProvider} where ${aiProvider.userId} = ${userId})`,
        projects: sql<string>`(select count(*) from ${project} where ${project.userId} = ${userId})`,
        agents: sql<string>`(select count(*) from ${agent} where ${agent.userId} = ${userId})`,
        prompts: sql<string>`(select count(*) from ${prompt} where ${prompt.userId} = ${userId})`,
        skills: sql<string>`(select count(*) from ${skill} where ${skill.userId} = ${userId})`,
        memories: sql<string>`(select count(*) from ${userMemory} where ${userMemory.userId} = ${userId})`,
        mcpServers: sql<string>`(select count(*) from ${mcpServer} where ${mcpServer.userId} = ${userId})`,
        uiTemplates: sql<string>`(select count(*) from ${uiTemplate} where ${uiTemplate.userId} = ${userId})`,
        workflows: sql<string>`(select count(*) from ${workflow} where ${workflow.userId} = ${userId})`,
        chats: sql<string>`(select count(*) from ${chat} where ${chat.userId} = ${userId} and ${chat.workflowId} is null)`,
      })
      .from(sql`(select 1) as _`);

    return ok({
      settings: toCount(row?.settings),
      providers: toCount(row?.providers),
      projects: toCount(row?.projects),
      agents: toCount(row?.agents),
      prompts: toCount(row?.prompts),
      skills: toCount(row?.skills),
      memories: toCount(row?.memories),
      mcpServers: toCount(row?.mcpServers),
      uiTemplates: toCount(row?.uiTemplates),
      workflows: toCount(row?.workflows),
      chats: toCount(row?.chats),
    });
  },
);
