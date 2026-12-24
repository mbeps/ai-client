"use server";

import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { agent } from "@/drizzle/schemas/agent-schema";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { project } from "@/drizzle/schemas/project-schema";
import { workflow, workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import {
  buildAgentEntities,
  buildChatAttMap,
  buildChatEntities,
  buildKbEntities,
  buildProjectEntities,
  buildWorkflowEntities,
  compareEntities,
  rollupChatTotals,
} from "@/lib/storage/build-storage-entities";
import { listStorageEntitiesSchema } from "@/schemas/settings/storage";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { ListStorageEntitiesInput } from "@/types/schemas/settings/storage";
import type {
  StorageEntityItem,
  StorageEntityListResult,
  StorageSort,
} from "@/types/settings/storage-stats";

const DEFAULT_PAGE_SIZE = 25;

/**
 * Lists user-owned workspace entities (chats, projects, workflows, knowledge
 * bases, and custom agents) with aggregated file storage footprints computed
 * strictly from PostgreSQL metadata.
 *
 * Workflow builder chats (`chat.workflowId IS NOT NULL`) are rolled into their
 * parent workflow so attachment bytes are never double-counted.
 *
 * ponytail: merges and paginates entity summaries in memory (ceiling: ~10k
 * entities per user); upgrade path: SQL `UNION ALL` with `LIMIT`/`OFFSET`.
 */
export const listStorageEntities = defineAction(
  async (
    input: ListStorageEntitiesInput = {},
  ): Promise<Result<StorageEntityListResult, CommonError>> => {
    const session = await requireSession();
    const validated = listStorageEntitiesSchema.parse(input);
    const userId = session.user.id;
    const typeFilter = validated.type ?? "all";
    const sort: StorageSort = validated.sort ?? "size_desc";
    const pageSize = validated.pageSize ?? DEFAULT_PAGE_SIZE;
    const page = validated.page ?? 1;
    const searchLower = validated.search?.toLowerCase() ?? "";

    const needChats =
      typeFilter === "all" ||
      typeFilter === "chat" ||
      typeFilter === "project" ||
      typeFilter === "agent";
    const needChatMessages = typeFilter === "all" || typeFilter === "chat";
    const needProjects = typeFilter === "all" || typeFilter === "project";
    const needWorkflows = typeFilter === "all" || typeFilter === "workflow";
    const needKbs = typeFilter === "all" || typeFilter === "knowledgebase";
    const needAgents = typeFilter === "all" || typeFilter === "agent";

    const [
      chatRows,
      chatMessageRows,
      chatAttachmentRows,
      projectRows,
      workflowRows,
      workflowRunRows,
      workflowRunAttRows,
      workflowChatAttRows,
      kbRows,
      kbDocRows,
      agentRows,
    ] = await Promise.all([
      needChats
        ? db
            .select({
              id: chat.id,
              title: chat.title,
              projectId: chat.projectId,
              projectName: project.name,
              agentId: chat.agentId,
              updatedAt: chat.updatedAt,
            })
            .from(chat)
            .leftJoin(project, eq(chat.projectId, project.id))
            .where(and(eq(chat.userId, userId), isNull(chat.workflowId)))
        : Promise.resolve([]),
      needChatMessages
        ? db
            .select({
              chatId: message.chatId,
              count: sql<number>`count(*)::int`,
            })
            .from(message)
            .innerJoin(chat, eq(message.chatId, chat.id))
            .where(and(eq(chat.userId, userId), isNull(chat.workflowId)))
            .groupBy(message.chatId)
        : Promise.resolve([]),
      needChats
        ? db
            .select({
              chatId: message.chatId,
              fileCount: sql<number>`count(*)::int`,
              bytes: sql<string>`coalesce(sum(${attachment.size}), 0)`,
            })
            .from(attachment)
            .innerJoin(message, eq(attachment.messageId, message.id))
            .innerJoin(chat, eq(message.chatId, chat.id))
            .where(
              and(
                eq(chat.userId, userId),
                eq(attachment.userId, userId),
                isNull(chat.workflowId),
              ),
            )
            .groupBy(message.chatId)
        : Promise.resolve([]),
      needProjects
        ? db
            .select({
              id: project.id,
              name: project.name,
              updatedAt: project.updatedAt,
            })
            .from(project)
            .where(eq(project.userId, userId))
        : Promise.resolve([]),
      needWorkflows
        ? db
            .select({
              id: workflow.id,
              name: workflow.name,
              updatedAt: workflow.updatedAt,
            })
            .from(workflow)
            .where(eq(workflow.userId, userId))
        : Promise.resolve([]),
      needWorkflows
        ? db
            .select({
              workflowId: workflowRun.workflowId,
              count: sql<number>`count(*)::int`,
            })
            .from(workflowRun)
            .where(eq(workflowRun.userId, userId))
            .groupBy(workflowRun.workflowId)
        : Promise.resolve([]),
      needWorkflows
        ? db
            .select({
              workflowId: workflowRun.workflowId,
              fileCount: sql<number>`count(*)::int`,
              bytes: sql<string>`coalesce(sum(${attachment.size}), 0)`,
            })
            .from(attachment)
            .innerJoin(
              workflowRun,
              eq(attachment.workflowRunId, workflowRun.id),
            )
            .where(
              and(
                eq(workflowRun.userId, userId),
                eq(attachment.userId, userId),
              ),
            )
            .groupBy(workflowRun.workflowId)
        : Promise.resolve([]),
      needWorkflows
        ? db
            .select({
              workflowId: chat.workflowId,
              fileCount: sql<number>`count(*)::int`,
              bytes: sql<string>`coalesce(sum(${attachment.size}), 0)`,
            })
            .from(attachment)
            .innerJoin(message, eq(attachment.messageId, message.id))
            .innerJoin(chat, eq(message.chatId, chat.id))
            .where(
              and(
                eq(chat.userId, userId),
                eq(attachment.userId, userId),
                isNotNull(chat.workflowId),
              ),
            )
            .groupBy(chat.workflowId)
        : Promise.resolve([]),
      needKbs
        ? db
            .select({
              id: knowledgebase.id,
              name: knowledgebase.name,
              updatedAt: knowledgebase.updatedAt,
            })
            .from(knowledgebase)
            .where(eq(knowledgebase.userId, userId))
        : Promise.resolve([]),
      needKbs
        ? db
            .select({
              kbId: kbDocument.kbId,
              fileCount: sql<number>`count(*)::int`,
              bytes: sql<string>`coalesce(sum(${kbDocument.size}), 0)`,
            })
            .from(kbDocument)
            .where(eq(kbDocument.userId, userId))
            .groupBy(kbDocument.kbId)
        : Promise.resolve([]),
      needAgents
        ? db
            .select({
              id: agent.id,
              name: agent.name,
              updatedAt: agent.updatedAt,
            })
            .from(agent)
            .where(eq(agent.userId, userId))
        : Promise.resolve([]),
    ]);

    const chatAttMap = buildChatAttMap(chatAttachmentRows);
    const { projectTotals, agentTotals } = rollupChatTotals(
      chatRows,
      chatAttMap,
    );

    const items: StorageEntityItem[] = [
      ...(needChatMessages
        ? buildChatEntities(chatRows, chatMessageRows, chatAttMap)
        : []),
      ...(needProjects ? buildProjectEntities(projectRows, projectTotals) : []),
      ...(needWorkflows
        ? buildWorkflowEntities(workflowRows, workflowRunRows, [
            ...workflowRunAttRows,
            ...workflowChatAttRows,
          ])
        : []),
      ...(needKbs ? buildKbEntities(kbRows, kbDocRows) : []),
      ...(needAgents ? buildAgentEntities(agentRows, agentTotals) : []),
    ];

    const filtered = searchLower
      ? items.filter((item) => item.name.toLowerCase().includes(searchLower))
      : items;

    filtered.sort((a, b) => compareEntities(a, b, sort));

    const total = filtered.length;
    const offset = (page - 1) * pageSize;

    return ok({
      items: filtered.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
    });
  },
  { allowWhenStorageFull: true },
);
