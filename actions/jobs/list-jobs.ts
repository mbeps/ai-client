"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { ROUTES } from "@/config/routes";
import { db } from "@/drizzle/db";
import { chat, message } from "@/drizzle/schemas/chat-schema";
import { kbDocument } from "@/drizzle/schemas/kb-document-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import {
  workflow,
  workflowNode,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";
import { defineAction } from "@/lib/factories/define-action";
import { fetchUserInngestRuns } from "@/lib/inngest/run-service";
import { ok } from "@/lib/result/ok";
import type { CommonError } from "@/types/error/common-error";
import type {
  JobApprovalInfo,
  JobItem,
  JobStatus,
  ListJobsResult,
} from "@/types/jobs";
import type { Result } from "@/types/result";
import type { PendingApproval } from "@/types/tool/approval";
import type {
  WorkflowNodeRunState,
  WorkflowRunStatus,
} from "@/types/workflows/workflow";

/**
 * Filter and pagination options for querying running Inngest jobs.
 */
export interface ListJobsOptions {
  /** Optional status filters to restrict retrieved runs. */
  status?: JobStatus[];
  /** Maximum number of job runs to return. */
  limit?: number;
}

const listJobsOptionsSchema = z
  .object({
    status: z
      .array(z.enum(["RUNNING", "QUEUED", "COMPLETED", "FAILED", "CANCELLED"]))
      .optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .optional();

/**
 * Buckets of collected entity identifiers partitioned by entity type.
 *
 * @author Maruf Bepary
 */
interface EntityIdBuckets {
  chatIds: Set<string>;
  workflowRunIds: Set<string>;
  translationIds: Set<string>;
  kbDocIds: Set<string>;
  kbIds: Set<string>;
}

/**
 * Chat entity summary projected from database for job display.
 *
 * @author Maruf Bepary
 */
interface ChatEntity {
  id: string;
  title: string;
  projectId: string | null;
  currentLeafId?: string | null;
}

/**
 * Transformation entity summary projected from database for job display.
 *
 * @author Maruf Bepary
 */
interface WorkflowEntity {
  id: string;
  workflowId: string;
  workflowName: string | null;
  status?: WorkflowRunStatus;
  currentNodeId?: string | null;
  nodeStates?: Record<string, WorkflowNodeRunState>;
}

/**
 * Translation workflow entity summary projected from database for job display.
 *
 * @author Maruf Bepary
 */
interface TranslationEntity {
  id: string;
  sourceLanguage: string;
  targetLanguage: string;
}

/**
 * Knowledge base document summary projected from database for job display.
 *
 * @author Maruf Bepary
 */
interface KbDocEntity {
  id: string;
  name: string;
  kbId: string;
}

/**
 * Knowledge base collection summary projected from database for job display.
 *
 * @author Maruf Bepary
 */
interface KbEntity {
  id: string;
  name: string;
}

/**
 * Pre-fetched lookup maps for enriching job items with entity names and URLs.
 *
 * @author Maruf Bepary
 */
interface EntityMaps {
  chatMap: Map<string, ChatEntity>;
  workflowMap: Map<string, WorkflowEntity>;
  translationMap: Map<string, TranslationEntity>;
  kbDocMap: Map<string, KbDocEntity>;
  kbMap: Map<string, KbEntity>;
  workflowNodeNameMap: Map<string, string>;
  chatApprovalMap: Map<string, PendingApproval[]>;
  chatApprovalOwnerRunIds: Set<string>;
}

function getJobRecencyMs(job: JobItem): number {
  return Date.parse(job.endedAt ?? job.startedAt ?? job.queuedAt);
}

/**
 * Selects at most one chat run per chatId to own pending approval display,
 * preferring an active RUNNING run over COMPLETED runs, then most recent.
 */
function selectChatApprovalOwnerRunIds(jobs: readonly JobItem[]): Set<string> {
  const bestByChatId = new Map<string, JobItem>();
  for (const job of jobs) {
    if (
      job.type !== "chat" ||
      !job.entityId ||
      (job.status !== "RUNNING" && job.status !== "COMPLETED")
    ) {
      continue;
    }
    const current = bestByChatId.get(job.entityId);
    const shouldReplace =
      !current ||
      (job.status === "RUNNING" && current.status !== "RUNNING") ||
      (job.status === current.status &&
        getJobRecencyMs(job) > getJobRecencyMs(current));
    if (shouldReplace) {
      bestByChatId.set(job.entityId, job);
    }
  }
  return new Set(Array.from(bestByChatId.values(), (j) => j.id));
}

function collectEntityIds(jobs: readonly JobItem[]): EntityIdBuckets {
  const buckets: EntityIdBuckets = {
    chatIds: new Set<string>(),
    workflowRunIds: new Set<string>(),
    translationIds: new Set<string>(),
    kbDocIds: new Set<string>(),
    kbIds: new Set<string>(),
  };

  for (const job of jobs) {
    if (!job.entityId) continue;
    switch (job.type) {
      case "chat":
        buckets.chatIds.add(job.entityId);
        break;
      case "workflow":
        buckets.workflowRunIds.add(job.entityId);
        break;
      case "translation":
        buckets.translationIds.add(job.entityId);
        break;
      case "kb-ingest":
        buckets.kbDocIds.add(job.entityId);
        break;
      case "kb-reindex":
        buckets.kbIds.add(job.entityId);
        break;
      default:
        break;
    }
  }

  return buckets;
}

/**
 * Batches parallel database queries for associated entities.
 *
 * @param userId - ID of current authenticated user to scope queries
 * @param buckets - Bucket sets containing IDs to look up
 * @returns Pre-populated entity lookup maps
 * @author Maruf Bepary
 */
async function fetchEntityMaps(
  userId: string,
  buckets: EntityIdBuckets,
  jobs: readonly JobItem[],
): Promise<EntityMaps> {
  const [chatRows, workflowRows, translationRows, kbDocRows, kbRows] =
    await Promise.all([
      buckets.chatIds.size > 0
        ? db
            .select({
              id: chat.id,
              title: chat.title,
              projectId: chat.projectId,
              currentLeafId: chat.currentLeafId,
            })
            .from(chat)
            .where(
              and(
                inArray(chat.id, [...buckets.chatIds]),
                eq(chat.userId, userId),
              ),
            )
        : Promise.resolve([]),

      buckets.workflowRunIds.size > 0
        ? db
            .select({
              id: workflowRun.id,
              workflowId: workflowRun.workflowId,
              workflowName: workflow.name,
              status: workflowRun.status,
              currentNodeId: workflowRun.currentNodeId,
              nodeStates: workflowRun.nodeStates,
            })
            .from(workflowRun)
            .leftJoin(workflow, eq(workflowRun.workflowId, workflow.id))
            .where(
              and(
                inArray(workflowRun.id, [...buckets.workflowRunIds]),
                eq(workflowRun.userId, userId),
              ),
            )
        : Promise.resolve([]),

      buckets.translationIds.size > 0
        ? db
            .select({
              id: workflowTranslation.id,
              sourceLanguage: workflowTranslation.sourceLanguage,
              targetLanguage: workflowTranslation.targetLanguage,
            })
            .from(workflowTranslation)
            .where(
              and(
                inArray(workflowTranslation.id, [...buckets.translationIds]),
                eq(workflowTranslation.userId, userId),
              ),
            )
        : Promise.resolve([]),

      buckets.kbDocIds.size > 0
        ? db
            .select({
              id: kbDocument.id,
              name: kbDocument.name,
              kbId: kbDocument.kbId,
            })
            .from(kbDocument)
            .where(
              and(
                inArray(kbDocument.id, [...buckets.kbDocIds]),
                eq(kbDocument.userId, userId),
              ),
            )
        : Promise.resolve([]),

      buckets.kbIds.size > 0
        ? db
            .select({
              id: knowledgebase.id,
              name: knowledgebase.name,
            })
            .from(knowledgebase)
            .where(
              and(
                inArray(knowledgebase.id, [...buckets.kbIds]),
                eq(knowledgebase.userId, userId),
              ),
            )
        : Promise.resolve([]),
    ]);

  const chatMap = new Map(chatRows.map((row) => [row.id, row]));
  const awaitingNodeIds = workflowRows
    .filter(
      (r) =>
        (r.status === "awaiting_review" ||
          r.status === "awaiting_tool_approval") &&
        Boolean(r.currentNodeId),
    )
    .map((r) => r.currentNodeId as string);

  const runningChatLeafIds = [
    ...new Set(
      jobs
        .filter(
          (j) =>
            j.type === "chat" &&
            (j.status === "RUNNING" || j.status === "COMPLETED") &&
            j.entityId,
        )
        .map((j) => chatMap.get(j.entityId as string)?.currentLeafId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [nodeRows, leafMessageRows] = await Promise.all([
    awaitingNodeIds.length > 0
      ? db
          .select({ id: workflowNode.id, name: workflowNode.name })
          .from(workflowNode)
          .where(inArray(workflowNode.id, awaitingNodeIds))
      : Promise.resolve([]),
    runningChatLeafIds.length > 0
      ? db
          .select({ id: message.id, metadata: message.metadata })
          .from(message)
          .where(inArray(message.id, runningChatLeafIds))
      : Promise.resolve([]),
  ]);

  const chatApprovalMap = new Map<string, PendingApproval[]>();
  for (const msgRow of leafMessageRows) {
    const meta = parseMessageMetadata(msgRow.metadata);
    if (meta.pendingApprovals.length > 0) {
      chatApprovalMap.set(msgRow.id, meta.pendingApprovals);
    }
  }

  return {
    chatMap,
    workflowMap: new Map(workflowRows.map((row) => [row.id, row])),
    translationMap: new Map(translationRows.map((row) => [row.id, row])),
    kbDocMap: new Map(kbDocRows.map((row) => [row.id, row])),
    kbMap: new Map(kbRows.map((row) => [row.id, row])),
    workflowNodeNameMap: new Map(nodeRows.map((row) => [row.id, row.name])),
    chatApprovalMap,
    chatApprovalOwnerRunIds: selectChatApprovalOwnerRunIds(jobs),
  };
}

/**
 * Enriches a chat job item with chat title and navigation URL.
 *
 * @param job - Raw job item
 * @param entity - Pre-fetched chat entity if still existing
 * @returns Enriched job item
 * @author Maruf Bepary
 */
function enrichChatJob(
  job: JobItem,
  entity?: ChatEntity,
  chatApprovalMap?: Map<string, PendingApproval[]>,
  isApprovalOwner = false,
): JobItem {
  if (!entity) {
    return {
      ...job,
      entityDeleted: true,
      title: "Chat (Deleted or Unavailable)",
      url: undefined,
    };
  }

  const pendingApprovals =
    isApprovalOwner && entity.currentLeafId
      ? chatApprovalMap?.get(entity.currentLeafId)
      : undefined;

  const approval: JobApprovalInfo | undefined =
    pendingApprovals && pendingApprovals.length > 0 && entity.currentLeafId
      ? {
          kind: "chat-tool",
          assistantMessageId: entity.currentLeafId,
          pendingApprovals,
        }
      : undefined;

  return {
    ...job,
    entityDeleted: false,
    title: entity.title || job.title,
    url: entity.projectId
      ? ROUTES.PROJECTS.chat(entity.projectId, entity.id)
      : ROUTES.CHATS.detail(entity.id),
    ...(approval ? { approval } : {}),
  };
}

/**
 * Resolves pending approval metadata for a paused workflow run if applicable.
 */
function resolveWorkflowJobApproval(
  entity: WorkflowEntity,
  workflowNodeNameMap?: Map<string, string>,
): JobApprovalInfo | undefined {
  if (!entity.currentNodeId) return undefined;
  const nodeState = entity.nodeStates?.[entity.currentNodeId];
  const nodeName = workflowNodeNameMap?.get(entity.currentNodeId);

  if (entity.status === "awaiting_review") {
    return {
      kind: "workflow-review",
      runId: entity.id,
      nodeId: entity.currentNodeId,
      nodeName,
      gateId: nodeState?.gateId,
      reviewPhase: nodeState?.reviewPhase,
    };
  }

  if (
    entity.status === "awaiting_tool_approval" &&
    nodeState?.pendingToolApprovals &&
    nodeState.pendingToolApprovals.length > 0
  ) {
    return {
      kind: "workflow-tool",
      runId: entity.id,
      nodeId: entity.currentNodeId,
      nodeName,
      gateId: nodeState.gateId,
      pendingApprovals: nodeState.pendingToolApprovals,
    };
  }

  return undefined;
}

/**
 * Enriches a transformation job item with agent name and run history URL.
 *
 * @param job - Raw job item
 * @param entity - Pre-fetched transformation entity if still existing
 * @param workflowNodeNameMap - Optional map of node IDs to node names
 * @returns Enriched job item
 * @author Maruf Bepary
 */
function enrichWorkflowJob(
  job: JobItem,
  entity?: WorkflowEntity,
  workflowNodeNameMap?: Map<string, string>,
): JobItem {
  if (!entity) {
    return {
      ...job,
      entityDeleted: true,
      title: "Workflow (Deleted or Unavailable)",
      url: undefined,
    };
  }

  const approval = resolveWorkflowJobApproval(entity, workflowNodeNameMap);

  return {
    ...job,
    entityDeleted: false,
    title: entity.workflowName || job.title,
    url: ROUTES.WORKFLOWS.AUTOMATIONS.runs(entity.workflowId, entity.id),
    ...(approval ? { approval } : {}),
  };
}

/**
 * Enriches a translation job item with source/target language pair subtitles.
 *
 * @param job - Raw job item
 * @param entity - Pre-fetched translation entity if still existing
 * @returns Enriched job item
 * @author Maruf Bepary
 */
function enrichTranslationJob(
  job: JobItem,
  entity?: TranslationEntity,
): JobItem {
  if (!entity) {
    return {
      ...job,
      entityDeleted: true,
      title: "Translation (Deleted or Unavailable)",
      url: undefined,
    };
  }
  return {
    ...job,
    entityDeleted: false,
    subtitle: `${entity.sourceLanguage} → ${entity.targetLanguage}`,
    url: ROUTES.WORKFLOWS.TRANSLATION.path,
  };
}

/**
 * Enriches a knowledge base document ingestion job item with document name.
 *
 * @param job - Raw job item
 * @param entity - Pre-fetched document entity if still existing
 * @returns Enriched job item
 * @author Maruf Bepary
 */
function enrichKbIngestJob(job: JobItem, entity?: KbDocEntity): JobItem {
  if (!entity) {
    return {
      ...job,
      entityDeleted: true,
      title: "Document (Deleted or Unavailable)",
      url: undefined,
    };
  }
  return {
    ...job,
    entityDeleted: false,
    title: entity.name,
    url: ROUTES.KNOWLEDGEBASES.detail(entity.kbId),
  };
}

/**
 * Enriches a knowledge base reindexing job item with knowledge base collection name.
 *
 * @param job - Raw job item
 * @param entity - Pre-fetched knowledge base entity if still existing
 * @returns Enriched job item
 * @author Maruf Bepary
 */
function enrichKbReindexJob(job: JobItem, entity?: KbEntity): JobItem {
  if (!entity) {
    return {
      ...job,
      entityDeleted: true,
      title: "Knowledge Base (Deleted or Unavailable)",
      url: undefined,
    };
  }
  return {
    ...job,
    entityDeleted: false,
    title: entity.name,
    url: ROUTES.KNOWLEDGEBASES.detail(entity.id),
  };
}

/**
 * Enriches an individual job item by looking up its associated entity in pre-fetched maps.
 *
 * @param job - Raw job item
 * @param maps - Pre-populated entity lookup maps
 * @returns Enriched job item with navigation URLs and display titles
 * @author Maruf Bepary
 */
function enrichJobItem(job: JobItem, maps: EntityMaps): JobItem {
  if (!job.entityId) {
    return { ...job };
  }

  switch (job.type) {
    case "chat":
      return enrichChatJob(
        job,
        maps.chatMap.get(job.entityId),
        maps.chatApprovalMap,
        maps.chatApprovalOwnerRunIds.has(job.id),
      );
    case "workflow":
      return enrichWorkflowJob(
        job,
        maps.workflowMap.get(job.entityId),
        maps.workflowNodeNameMap,
      );
    case "translation":
      return enrichTranslationJob(job, maps.translationMap.get(job.entityId));
    case "kb-ingest":
      return enrichKbIngestJob(job, maps.kbDocMap.get(job.entityId));
    case "kb-reindex":
      return enrichKbReindexJob(job, maps.kbMap.get(job.entityId));
    default:
      return { ...job };
  }
}

/**
 * Server Action that retrieves and enriches Inngest background job runs for the authenticated user.
 *
 * First queries the Inngest GraphQL/REST run service for the user's active and recent runs.
 * If Inngest is offline or unreachable, gracefully returns an empty job list with `offline: true`.
 *
 * When runs are present, performs batch database queries across associated entities
 * (chats, transform runs/agents, workflow translations, KB documents, and knowledge bases)
 * to enrich jobs with human-readable titles and navigation URLs.
 * If an entity has been deleted from PostgreSQL, marks `entityDeleted: true`, assigns a descriptive
 * fallback title, and clears the navigation URL.
 *
 * @param options Optional status filter and pagination limit.
 * @returns Result object containing enriched jobs, offline flag, and optional error message.
 * @author Maruf Bepary
 */
export const listJobs = defineAction(
  async (
    options?: ListJobsOptions,
  ): Promise<Result<ListJobsResult, CommonError>> => {
    const session = await requireSession();
    const validatedOptions = listJobsOptionsSchema.parse(options);
    const userId = session.user.id;
    const result = await fetchUserInngestRuns(userId, validatedOptions);

    if (result.offline || !result.jobs || result.jobs.length === 0) {
      return ok({
        jobs: [],
        offline: result.offline,
        error: result.error,
      });
    }

    const buckets = collectEntityIds(result.jobs);
    const maps = await fetchEntityMaps(userId, buckets, result.jobs);
    const enrichedJobs = result.jobs.map((job) => enrichJobItem(job, maps));

    return ok({
      jobs: enrichedJobs,
      offline: result.offline,
      error: result.error,
    });
  },
);
