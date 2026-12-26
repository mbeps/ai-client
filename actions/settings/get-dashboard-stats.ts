"use server";

import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  mcpServer,
  userMcpServerInstall,
} from "@/drizzle/schemas/mcp-server-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { prompt } from "@/drizzle/schemas/prompt-schema";
import { skill } from "@/drizzle/schemas/skill-schema";
import { userMemory } from "@/drizzle/schemas/user-memory-schema";
import {
  workflow,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type {
  DailyActivityPoint,
  DashboardStats,
  KbDocumentStats,
  KbDocumentStatus,
  WorkflowTranslationStatus,
} from "@/types/settings/dashboard-stats";
import type { WorkflowRunStatus } from "@/types/workflows/workflow";

const ACTIVITY_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Coerces a raw SQL aggregate value to a finite number, defaulting to 0.
 */
function toNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Formats a Date or ISO-like string as a `YYYY-MM-DD` key.
 */
function toIsoDateKey(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString().slice(0, 10)
    : String(value).slice(0, 10);
}

/**
 * Initializes zeroed counts for all expected status keys and populates them from SQL rows.
 */
function accumulateStatusCounts<T extends string>(
  keys: readonly T[],
  rows: ReadonlyArray<{ status: string; count: unknown }>,
): Record<T, number> {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<
    T,
    number
  >;
  for (const row of rows) {
    if (Object.hasOwn(counts, row.status)) {
      counts[row.status as T] = toNumber(row.count);
    }
  }
  return counts;
}

/**
 * Aggregates grouped KB document rows into totals and per-status counts.
 */
function buildKbDocumentStats(
  rows: ReadonlyArray<{
    status: string;
    count: unknown;
    bytes: unknown;
    chunks: unknown;
    tokens: unknown;
  }>,
): KbDocumentStats {
  const byStatus: Record<KbDocumentStatus, number> = {
    pending: 0,
    processing: 0,
    ready: 0,
    failed: 0,
  };
  let total = 0;
  let bytes = 0;
  let chunks = 0;
  let tokens = 0;

  for (const row of rows) {
    const count = toNumber(row.count);
    total += count;
    bytes += toNumber(row.bytes);
    chunks += toNumber(row.chunks);
    tokens += toNumber(row.tokens);
    if (Object.hasOwn(byStatus, row.status)) {
      byStatus[row.status as KbDocumentStatus] = count;
    }
  }

  return { total, bytes, chunks, tokens, byStatus };
}

/**
 * Builds a dense 30-day UTC daily activity series, zero-filling days with no chats.
 */
function buildDailyActivitySeries(
  rows: ReadonlyArray<{ day: Date | string; count: unknown }>,
  now: Date,
): DailyActivityPoint[] {
  const countsByDay = new Map<string, number>();
  for (const row of rows) {
    countsByDay.set(toIsoDateKey(row.day), toNumber(row.count));
  }

  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const series: DailyActivityPoint[] = [];

  for (let offset = ACTIVITY_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(todayUtcMs - offset * DAY_MS)
      .toISOString()
      .slice(0, 10);
    series.push({ date, count: countsByDay.get(date) ?? 0 });
  }

  return series;
}

/**
 * Aggregates user-scoped workspace, configuration, storage, RAG, workflow run,
 * and 30-day chat activity statistics from indexed PostgreSQL columns.
 *
 * Intentionally skips `message.metadata` parsing and Qdrant/MinIO network calls
 * so `/settings/dashboard` renders fast with zero schema changes.
 * Collapses the 14 scalar summary counts into 1 scalar-subquery SELECT so peak
 * pool usage stays at 5 connections per load instead of 18.
 */
export const getDashboardStats = defineAction(
  async (): Promise<Result<DashboardStats, CommonError>> => {
    const session = await requireSession();
    const userId = session.user.id;
    const now = new Date();
    const windowStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
        (ACTIVITY_WINDOW_DAYS - 1) * DAY_MS,
    );
    const dayExpr = sql`date_trunc('day', ${chat.createdAt})::date`;

    const [
      [summaryRow],
      kbDocRows,
      workflowRunRows,
      translationRows,
      chatActivityRows,
    ] = await Promise.all([
      db
        .select({
          chats: sql<string>`(select count(*) from ${chat} where ${chat.userId} = ${userId})`,
          // ponytail: joins `chat` because `message` has no `user_id` column.
          // Explicit table qualifiers are required because Drizzle omits them in single-table `from(sql\`(select 1) as _\`)`.
          // Drop or cache this count first if per-user message counts reach millions.
          messages: sql<string>`(select count(*) from ${message} inner join ${chat} on ${message}."chat_id" = ${chat}."id" where ${chat}."user_id" = ${userId})`,
          projects: sql<string>`(select count(*) from ${project} where ${project.userId} = ${userId})`,
          agents: sql<string>`(select count(*) from ${agent} where ${agent.userId} = ${userId})`,
          knowledgebases: sql<string>`(select count(*) from ${knowledgebase} where ${knowledgebase.userId} = ${userId})`,
          workflows: sql<string>`(select count(*) from ${workflow} where ${workflow.userId} = ${userId})`,
          providersTotal: sql<string>`(select count(*) from ${aiProvider} where ${aiProvider.userId} = ${userId})`,
          providersEnabled: sql<string>`(select count(*) from ${aiProvider} where ${aiProvider.userId} = ${userId} and ${aiProvider.isEnabled} = true)`,
          modelsTotal: sql<string>`(select count(*) from ${aiModel} where ${aiModel.userId} = ${userId})`,
          modelsEnabled: sql<string>`(select count(*) from ${aiModel} where ${aiModel.userId} = ${userId} and ${aiModel.isEnabled} = true)`,
          prompts: sql<string>`(select count(*) from ${prompt} where ${prompt.userId} = ${userId})`,
          skillsTotal: sql<string>`(select count(*) from ${skill} where ${skill.userId} = ${userId})`,
          skillsEnabled: sql<string>`(select count(*) from ${skill} where ${skill.userId} = ${userId} and ${skill.enabled} = true)`,
          memories: sql<string>`(select count(*) from ${userMemory} where ${userMemory.userId} = ${userId})`,
          ownedMcpTotal: sql<string>`(select count(*) from ${mcpServer} where ${mcpServer.userId} = ${userId})`,
          ownedMcpEnabled: sql<string>`(select count(*) from ${mcpServer} where ${mcpServer.userId} = ${userId} and ${mcpServer.enabled} = true)`,
          installedMcpTotal: sql<string>`(select count(*) from ${userMcpServerInstall} where ${userMcpServerInstall.userId} = ${userId})`,
          installedMcpEnabled: sql<string>`(select count(*) from ${userMcpServerInstall} where ${userMcpServerInstall.userId} = ${userId} and ${userMcpServerInstall.enabled} = true)`,
          attachmentsCount: sql<string>`(select count(*) from ${attachment} where ${attachment.userId} = ${userId})`,
          attachmentsBytes: sql<string>`(select coalesce(sum(${attachment.size}), 0) from ${attachment} where ${attachment.userId} = ${userId})`,
        })
        .from(sql`(select 1) as _`),
      db
        .select({
          status: kbDocument.status,
          count: sql<string>`count(*)`,
          bytes: sql<string>`coalesce(sum(${kbDocument.size}), 0)`,
          chunks: sql<string>`coalesce(sum(${kbDocument.chunkCount}), 0)`,
          tokens: sql<string>`coalesce(sum(${kbDocument.tokenCount}), 0)`,
        })
        .from(kbDocument)
        .where(eq(kbDocument.userId, userId))
        .groupBy(kbDocument.status),
      db
        .select({
          status: workflowRun.status,
          count: sql<string>`count(*)`,
        })
        .from(workflowRun)
        .where(eq(workflowRun.userId, userId))
        .groupBy(workflowRun.status),
      db
        .select({
          status: workflowTranslation.status,
          count: sql<string>`count(*)`,
        })
        .from(workflowTranslation)
        .where(eq(workflowTranslation.userId, userId))
        .groupBy(workflowTranslation.status),
      db
        .select({
          day: sql<Date | string>`${dayExpr}`,
          count: sql<string>`count(*)`,
        })
        .from(chat)
        .where(and(eq(chat.userId, userId), gte(chat.createdAt, windowStart)))
        .groupBy(dayExpr)
        .orderBy(sql`${dayExpr} asc`),
    ]);

    return ok({
      workspace: {
        chats: toNumber(summaryRow?.chats),
        messages: toNumber(summaryRow?.messages),
        projects: toNumber(summaryRow?.projects),
        agents: toNumber(summaryRow?.agents),
        knowledgebases: toNumber(summaryRow?.knowledgebases),
        workflows: toNumber(summaryRow?.workflows),
      },
      config: {
        providers: {
          total: toNumber(summaryRow?.providersTotal),
          enabled: toNumber(summaryRow?.providersEnabled),
        },
        models: {
          total: toNumber(summaryRow?.modelsTotal),
          enabled: toNumber(summaryRow?.modelsEnabled),
        },
        prompts: toNumber(summaryRow?.prompts),
        skills: {
          total: toNumber(summaryRow?.skillsTotal),
          enabled: toNumber(summaryRow?.skillsEnabled),
        },
        memories: toNumber(summaryRow?.memories),
        connectors: {
          total:
            toNumber(summaryRow?.ownedMcpTotal) +
            toNumber(summaryRow?.installedMcpTotal),
          enabled:
            toNumber(summaryRow?.ownedMcpEnabled) +
            toNumber(summaryRow?.installedMcpEnabled),
        },
      },
      attachments: {
        count: toNumber(summaryRow?.attachmentsCount),
        bytes: toNumber(summaryRow?.attachmentsBytes),
      },
      kbDocuments: buildKbDocumentStats(kbDocRows),
      workflowRuns: accumulateStatusCounts<WorkflowRunStatus>(
        workflowRun.status.enumValues,
        workflowRunRows,
      ),
      workflowTranslations: accumulateStatusCounts<WorkflowTranslationStatus>(
        workflowTranslation.status.enumValues,
        translationRows,
      ),
      chatActivity30d: buildDailyActivitySeries(chatActivityRows, now),
    });
  },
);
