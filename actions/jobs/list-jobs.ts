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
import { fetchUserInngestRuns } from "@/lib/inngest/run-service/fetch-user-inngest-runs";
import { accessibleWhere } from "@/lib/permissions/accessible-where";
import { ok } from "@/lib/result/ok";
import type { ListJobsOptions } from "@/types/actions/jobs/list-jobs";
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

const ACTIVE_WORKFLOW_RUN_STATUSES = [
  "pending",
  "running",
  "awaiting_review",
  "awaiting_tool_approval",
] as const;

const listJobsOptionsSchema = z
  .object({
    status: z
      .array(z.enum(["RUNNING", "QUEUED", "COMPLETED", "FAILED", "CANCELLED"]))
      .optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .optional();

/**
 * Deduplicated entity IDs grouped by job type for batch database enrichment.
 */
interface EntityIdBuckets {
  chatIds: Set<string>;
  workflowRunIds: Set<string>;
  translationIds: Set<string>;
  kbDocIds: Set<string>;
  kbIds: Set<string>;
}

/**
 * Minimal chat row fields needed to enrich a chat job entry.
 */
interface ChatEntity {
  id: string;
  title: string;
  projectId: string | null;
  currentLeafId?: string | null;
}

/**
 * Minimal workflow run fields needed to enrich a workflow job entry.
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
 * Active workflow run row fetched directly from PostgreSQL to backfill Inngest `/v2/runs` omissions.
 */
interface ActiveWorkflowRunRow extends WorkflowEntity {
  status: WorkflowRunStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Minimal workflow translation fields needed to enrich a translation job entry.
 */
interface TranslationEntity {
  id: string;
  status?: string;
  sourceLanguage: string;
  targetLanguage: string;
}

/**
 * Minimal KB document fields needed to enrich a `kb-ingest` job entry.
 */
interface KbDocEntity {
  id: string;
  name: string;
  kbId: string;
}

/**
 * Minimal knowledge base fields needed to enrich a `kb-reindex` job entry.
 */
interface KbEntity {
  id: string;
  name: string;
}

/**
 * Lookup maps fetched in batch to enrich Inngest job items with entity metadata and approvals.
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
  stoppedRunIdsByChat?: Map<string, Set<string>>;
}

/**
 * Returns the most relevant timestamp in milliseconds for sorting job recency.
 */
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

/**
 * Collects unique entity IDs from jobs, bucketed by job type.
 */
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
 * Batch-fetches entity metadata, workflow node names, and pending chat approvals for the given job buckets.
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
                accessibleWhere("chat", userId, "read"),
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
              status: workflowTranslation.status,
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
            .innerJoin(knowledgebase, eq(kbDocument.kbId, knowledgebase.id))
            .where(
              and(
                inArray(kbDocument.id, [...buckets.kbDocIds]),
                accessibleWhere("knowledgebase", userId, "read"),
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
                accessibleWhere("knowledgebase", userId, "read"),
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

  const chatIdsForStopped = [
    ...new Set(
      jobs
        .filter(
          (j) => j.type === "chat" && j.status === "COMPLETED" && j.entityId,
        )
        .map((j) => j.entityId as string)
        .filter((id) => chatMap.has(id)),
    ),
  ];

  const [nodeRows, leafMessageRows, stoppedMessageRows] = await Promise.all([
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
    chatIdsForStopped.length > 0
      ? db
          .select({ chatId: message.chatId, metadata: message.metadata })
          .from(message)
          .where(
            and(
              inArray(message.chatId, chatIdsForStopped),
              eq(message.role, "assistant"),
            ),
          )
      : Promise.resolve([]),
  ]);

  const chatApprovalMap = new Map<string, PendingApproval[]>();
  for (const msgRow of leafMessageRows) {
    const meta = parseMessageMetadata(msgRow.metadata);
    if (meta.pendingApprovals.length > 0) {
      chatApprovalMap.set(msgRow.id, meta.pendingApprovals);
    }
  }

  const stoppedRunIdsByChat = new Map<string, Set<string>>();
  for (const msgRow of stoppedMessageRows) {
    const meta = parseMessageMetadata(msgRow.metadata);
    if (meta.stopped && meta.stoppedRunId) {
      const set = stoppedRunIdsByChat.get(msgRow.chatId) ?? new Set<string>();
      set.add(meta.stoppedRunId);
      stoppedRunIdsByChat.set(msgRow.chatId, set);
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
    stoppedRunIdsByChat,
  };
}

/**
 * Marks a job as referencing a deleted or inaccessible entity and clears its navigation URL.
 */
function deletedEntityJob(job: JobItem, label: string): JobItem {
  return {
    ...job,
    entityDeleted: true,
    title: `${label} (Deleted or Unavailable)`,
    url: undefined,
  };
}

/**
 * Enriches a chat job with its title, route URL, and any pending tool approvals owned by this run.
 */
function enrichChatJob(
  job: JobItem,
  entity?: ChatEntity,
  chatApprovalMap?: Map<string, PendingApproval[]>,
  isApprovalOwner = false,
  stoppedRunIdsByChat?: Map<string, Set<string>>,
): JobItem {
  if (!entity) return deletedEntityJob(job, "Chat");

  const isStoppedRun = Boolean(
    job.status === "COMPLETED" &&
      stoppedRunIdsByChat?.get(entity.id)?.has(job.id),
  );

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
    ...(isStoppedRun ? { status: "CANCELLED" as const } : {}),
    entityDeleted: false,
    title: entity.title || job.title,
    url: entity.projectId
      ? ROUTES.PROJECTS.chat(entity.projectId, entity.id)
      : ROUTES.CHATS.detail(entity.id),
    ...(approval ? { approval } : {}),
  };
}

/**
 * Extracts pending workflow review or tool-approval metadata for an awaiting workflow run.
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
 * Enriches a workflow job with its workflow name, run URL, and pending approval info.
 */
function enrichWorkflowJob(
  job: JobItem,
  entity?: WorkflowEntity,
  workflowNodeNameMap?: Map<string, string>,
): JobItem {
  if (!entity) return deletedEntityJob(job, "Workflow");

  const approval = resolveWorkflowJobApproval(entity, workflowNodeNameMap);

  return {
    ...job,
    ...(job.status === "COMPLETED" && entity.status === "failed"
      ? { status: "FAILED" as const, errorMessage: "Job execution failed" }
      : {}),
    entityDeleted: false,
    title: entity.workflowName || job.title,
    url: ROUTES.WORKFLOWS.AUTOMATIONS.runs(entity.workflowId, entity.id),
    ...(approval ? { approval } : {}),
  };
}

/**
 * Enriches a translation job with its language pair subtitle and translation route URL.
 */
function enrichTranslationJob(
  job: JobItem,
  entity?: TranslationEntity,
): JobItem {
  if (!entity) return deletedEntityJob(job, "Translation");
  return {
    ...job,
    ...(job.status === "COMPLETED" && entity.status === "failed"
      ? { status: "FAILED" as const, errorMessage: "Job execution failed" }
      : {}),
    entityDeleted: false,
    subtitle: `${entity.sourceLanguage} → ${entity.targetLanguage}`,
    url: ROUTES.WORKFLOWS.TRANSLATION.path,
  };
}

/**
 * Enriches a KB document ingestion job with the document name and KB detail URL.
 */
function enrichKbIngestJob(job: JobItem, entity?: KbDocEntity): JobItem {
  if (!entity) return deletedEntityJob(job, "Document");
  return {
    ...job,
    entityDeleted: false,
    title: entity.name,
    url: ROUTES.KNOWLEDGEBASES.detail(entity.kbId),
  };
}

/**
 * Enriches a KB reindex job with the knowledge base name and detail URL.
 */
function enrichKbReindexJob(job: JobItem, entity?: KbEntity): JobItem {
  if (!entity) return deletedEntityJob(job, "Knowledge Base");
  return {
    ...job,
    entityDeleted: false,
    title: entity.name,
    url: ROUTES.KNOWLEDGEBASES.detail(entity.id),
  };
}

/**
 * Dispatches a single job item to the enrichment helper matching its type.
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
        maps.stoppedRunIdsByChat,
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
/**
 * Fetches active workflow runs owned by the user directly from PostgreSQL.
 * The Inngest v2 dev API omits runs triggered with custom event IDs (`workflow-run:...`)
 * from `/v2/runs?query=event.data.userId == "..."`, so we merge missing active rows here.
 */
async function fetchActiveWorkflowRuns(
  userId: string,
): Promise<ActiveWorkflowRunRow[]> {
  return db
    .select({
      id: workflowRun.id,
      workflowId: workflowRun.workflowId,
      workflowName: workflow.name,
      status: workflowRun.status,
      currentNodeId: workflowRun.currentNodeId,
      nodeStates: workflowRun.nodeStates,
      createdAt: workflowRun.createdAt,
      updatedAt: workflowRun.updatedAt,
    })
    .from(workflowRun)
    .leftJoin(workflow, eq(workflowRun.workflowId, workflow.id))
    .where(
      and(
        eq(workflowRun.userId, userId),
        inArray(workflowRun.status, [...ACTIVE_WORKFLOW_RUN_STATUSES]),
      ),
    );
}

/**
 * Synthesizes `JobItem` entries for active DB workflow runs omitted by Inngest's run query,
 * deduplicating against runs already returned by Inngest and respecting any status filter.
 */
async function buildSyntheticWorkflowJobs(
  activeRows: readonly ActiveWorkflowRunRow[],
  inngestJobs: readonly JobItem[],
  statusFilter?: readonly JobStatus[],
): Promise<JobItem[]> {
  if (activeRows.length === 0) return [];

  const existingIds = new Set(
    inngestJobs
      .filter((job) => job.type === "workflow" && job.entityId)
      .map((job) => job.entityId as string),
  );

  const missingRows = activeRows.filter((row) => {
    if (existingIds.has(row.id)) return false;
    const jobStatus: JobStatus =
      row.status === "pending" ? "QUEUED" : "RUNNING";
    return !statusFilter?.length || statusFilter.includes(jobStatus);
  });

  if (missingRows.length === 0) return [];

  const awaitingNodeIds = missingRows
    .filter(
      (r) =>
        (r.status === "awaiting_review" ||
          r.status === "awaiting_tool_approval") &&
        Boolean(r.currentNodeId),
    )
    .map((r) => r.currentNodeId as string);

  const nodeNameMap =
    awaitingNodeIds.length > 0
      ? new Map(
          (
            await db
              .select({ id: workflowNode.id, name: workflowNode.name })
              .from(workflowNode)
              .where(inArray(workflowNode.id, awaitingNodeIds))
          ).map((row) => [row.id, row.name]),
        )
      : new Map<string, string>();

  return missingRows.map((row) => {
    const isPending = row.status === "pending";
    const approval = resolveWorkflowJobApproval(row, nodeNameMap);
    return {
      id: `workflow-run:${row.id}`,
      functionId: "run-workflow-automation",
      functionName: "run-workflow-automation",
      eventName: "workflows/execute.run",
      type: "workflow" as const,
      title: row.workflowName || "DAG Workflow",
      status: isPending ? ("QUEUED" as const) : ("RUNNING" as const),
      queuedAt: row.createdAt.toISOString(),
      startedAt: isPending ? null : row.updatedAt.toISOString(),
      endedAt: null,
      url: ROUTES.WORKFLOWS.AUTOMATIONS.runs(row.workflowId, row.id),
      entityId: row.id,
      entityDeleted: false,
      ...(approval ? { approval } : {}),
    };
  });
}

export const listJobs = defineAction(
  async (
    options?: ListJobsOptions,
  ): Promise<Result<ListJobsResult, CommonError>> => {
    const session = await requireSession();
    const validatedOptions = listJobsOptionsSchema.parse(options);
    const userId = session.user.id;
    const statusFilter = validatedOptions?.status;
    const fetchOptions = statusFilter?.includes("CANCELLED")
      ? {
          ...validatedOptions,
          status: Array.from(
            new Set<JobStatus>([...statusFilter, "COMPLETED"]),
          ),
        }
      : validatedOptions;

    const [result, activeWorkflowRows] = await Promise.all([
      fetchUserInngestRuns(userId, fetchOptions),
      fetchActiveWorkflowRuns(userId),
    ]);

    if (!result.ok) {
      return ok({ jobs: [], offline: true, error: result.error.message });
    }

    const syntheticJobs = await buildSyntheticWorkflowJobs(
      activeWorkflowRows,
      result.value,
      statusFilter,
    );

    if (result.value.length === 0) return ok({ jobs: syntheticJobs });

    const buckets = collectEntityIds(result.value);
    const maps = await fetchEntityMaps(userId, buckets, result.value);
    const enriched = result.value
      .map((job) => enrichJobItem(job, maps))
      .filter(
        (job) => !statusFilter?.length || statusFilter.includes(job.status),
      );
    return ok({
      jobs: [...enriched, ...syntheticJobs],
    });
  },
);
