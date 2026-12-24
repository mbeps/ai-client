"use server";

import { and, count, eq, isNull } from "drizzle-orm";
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

async function countRows(query: Promise<{ value: number }[]>): Promise<number> {
  const rows = await query;
  return rows[0]?.value ?? 0;
}

/**
 * Returns lightweight SQL row counts per exportable section for the authenticated user.
 * Workflow-internal chats (`workflowId IS NOT NULL`) are excluded from the chat count.
 */
export const getExportCounts = defineAction(
  async (): Promise<
    Result<Record<DataTransferSection, number>, CommonError>
  > => {
    const session = await requireSession();
    const userId = session.user.id;

    const entries: [DataTransferSection, Promise<{ value: number }[]>][] = [
      [
        "settings",
        db
          .select({ value: count() })
          .from(userSettings)
          .where(eq(userSettings.userId, userId)),
      ],
      [
        "providers",
        db
          .select({ value: count() })
          .from(aiProvider)
          .where(eq(aiProvider.userId, userId)),
      ],
      [
        "projects",
        db
          .select({ value: count() })
          .from(project)
          .where(eq(project.userId, userId)),
      ],
      [
        "agents",
        db
          .select({ value: count() })
          .from(agent)
          .where(eq(agent.userId, userId)),
      ],
      [
        "prompts",
        db
          .select({ value: count() })
          .from(prompt)
          .where(eq(prompt.userId, userId)),
      ],
      [
        "skills",
        db
          .select({ value: count() })
          .from(skill)
          .where(eq(skill.userId, userId)),
      ],
      [
        "memories",
        db
          .select({ value: count() })
          .from(userMemory)
          .where(eq(userMemory.userId, userId)),
      ],
      [
        "mcpServers",
        db
          .select({ value: count() })
          .from(mcpServer)
          .where(eq(mcpServer.userId, userId)),
      ],
      [
        "uiTemplates",
        db
          .select({ value: count() })
          .from(uiTemplate)
          .where(eq(uiTemplate.userId, userId)),
      ],
      [
        "workflows",
        db
          .select({ value: count() })
          .from(workflow)
          .where(eq(workflow.userId, userId)),
      ],
      [
        "chats",
        db
          .select({ value: count() })
          .from(chat)
          .where(and(eq(chat.userId, userId), isNull(chat.workflowId))),
      ],
    ];

    const resolved = await Promise.all(
      entries.map(
        async ([section, query]) => [section, await countRows(query)] as const,
      ),
    );

    return ok(
      Object.fromEntries(resolved) as Record<DataTransferSection, number>,
    );
  },
);
