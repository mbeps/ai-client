import { randomBytes } from "crypto";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import {
  workflow,
  workflowEdge,
  workflowNode,
} from "@/drizzle/schemas/workflow-schema";
import {
  validateTargetSubagentIds,
  withSubagentLinkLock,
} from "@/lib/agents/validate-subagent-links";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { checkPermittedFields } from "@/lib/permissions/check-permitted-fields";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { assertWorkflowNodeReferencesUnchanged } from "@/lib/workflows/assert-node-references-unchanged";
import { assertWorkflowAgentsOwned } from "@/lib/workflows/assert-workflow-agents-owned";
import { assertWorkflowKbsOwned } from "@/lib/workflows/assert-workflow-kbs-owned";
import { redactUrlCredentials } from "@/lib/workflows/redact-url-credentials";
import { redactWorkflowForRole } from "@/lib/workflows/redact-workflow-for-role";
import { syncWorkflowSchedules } from "@/lib/workflows/sync-workflow-schedules";
import {
  buildDefaultWorkflowGraph,
  insertWorkflowGraph,
  remapWorkflowGraphIds,
  validateWorkflowGraphInput,
} from "@/lib/workflows/workflow-graph-persistence";
import {
  createWorkflowSchema,
  updateWorkflowSchema,
} from "@/schemas/workflows/workflow";
import type { WorkflowRow } from "@/types/db/workflow-schema";
import type { CommonError } from "@/types/error/common-error";
import type { SubagentLinkTx } from "@/types/lib/agents/validate-subagent-links";
import type { Result } from "@/types/result";

import type { WorkflowNode } from "@/types/workflows/workflow";

/** Collects all unique subagent IDs referenced across a workflow's nodes. */
function collectAllWorkflowSubagentIds(
  workflowSubagentIds: string[] | undefined,
  nodes: WorkflowNode[] | undefined,
): string[] {
  const ids = new Set<string>(workflowSubagentIds ?? []);
  for (const node of nodes ?? []) {
    if (node.data.kind === "ai_step" && Array.isArray(node.data.subagentIds)) {
      for (const id of node.data.subagentIds) {
        ids.add(id);
      }
    }
  }
  return Array.from(ids);
}

/**
 * Restores stored raw `http_request` header values and credential-bearing URLs
 * for non-owner saves after `assertWorkflowNodeReferencesUnchanged` has verified
 * keys and sentinels match 1:1.
 */
function restoreStoredHttpHeaders(
  existingNodes: WorkflowNode[],
  nextNodes: WorkflowNode[],
): WorkflowNode[] {
  const existingHttpById = new Map<
    string,
    Extract<WorkflowNode["data"], { kind: "http_request" }>
  >();
  for (const node of existingNodes) {
    if (node.data.kind === "http_request") {
      existingHttpById.set(node.id, node.data);
    }
  }
  return nextNodes.map((node) => {
    if (node.data.kind !== "http_request") {
      return node;
    }
    const stored = existingHttpById.get(node.id);
    if (!stored) {
      return node;
    }
    const hasRedactedUrl = redactUrlCredentials(stored.url) !== stored.url;
    return {
      ...node,
      data: {
        ...node.data,
        url: hasRedactedUrl ? stored.url : node.data.url,
        headers: stored.headers.length > 0 ? stored.headers : node.data.headers,
      },
    };
  });
}

/** Builds the database update payload for persisting workflow metadata and graph fields. */
function buildWorkflowUpdateValues(
  validated: z.infer<typeof updateWorkflowSchema>,
): Record<string, unknown> {
  const values: Record<string, unknown> = { updatedAt: new Date() };
  if (validated.name !== undefined) values.name = validated.name;
  if (validated.description !== undefined)
    values.description = validated.description;
  if (validated.globalContext !== undefined)
    values.globalContext = validated.globalContext;
  if (validated.modelId !== undefined) values.modelId = validated.modelId;
  if (validated.reasoningEffort !== undefined)
    values.reasoningEffort = validated.reasoningEffort;
  if (validated.tools !== undefined) values.tools = validated.tools;
  if (validated.skillMode !== undefined) values.skillMode = validated.skillMode;
  if (validated.skillIds !== undefined) values.skillIds = validated.skillIds;
  if (validated.knowledgeBaseIds !== undefined)
    values.knowledgeBaseIds = validated.knowledgeBaseIds;
  if (validated.subagentIds !== undefined)
    values.subagentIds = validated.subagentIds;
  if (validated.requiresFileUpload !== undefined)
    values.requiresFileUpload = validated.requiresFileUpload;
  if (validated.canvasConfig !== undefined)
    values.canvasConfig = validated.canvasConfig;
  if (validated.approvalConfig !== undefined)
    values.approvalConfig = validated.approvalConfig;
  return values;
}

/**
 * Creates a new visual DAG workflow with validated nodes, edges, KB ownership,
 * and subagent links for `userId`.
 */
export async function createWorkflowForUser(
  userId: string,
  data: z.input<typeof createWorkflowSchema>,
): Promise<Result<WorkflowRow, CommonError>> {
  const parsed = createWorkflowSchema.safeParse(data);
  if (!parsed.success) {
    const issues = formatZodErrorIssues(parsed.error);
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: issues[0],
      issues,
    });
  }
  const validated = parsed.data;

  const defaults = buildDefaultWorkflowGraph();
  const nodes = validated.nodes ?? defaults.nodes;
  const edges = validated.edges ?? (validated.nodes ? [] : defaults.edges);

  const graphCheck = validateWorkflowGraphInput(nodes, edges);
  if (!graphCheck.ok) {
    return graphCheck;
  }

  const remappedGraph = remapWorkflowGraphIds(nodes, edges);
  if (!remappedGraph.ok) {
    return remappedGraph;
  }
  const persistedNodes = remappedGraph.value.nodes;
  const persistedEdges = remappedGraph.value.edges;

  if (
    !(await assertWorkflowKbsOwned(userId, validated.knowledgeBaseIds, nodes))
  ) {
    return fail({
      code: ERROR_CODE.FORBIDDEN,
      message: "One or more knowledge bases are not accessible",
    });
  }

  if (!(await assertWorkflowAgentsOwned(userId, nodes))) {
    return fail({
      code: ERROR_CODE.FORBIDDEN,
      message: "One or more agents are not accessible",
    });
  }

  const subagentIds = validated.subagentIds ?? [];
  const allSubagentIds = collectAllWorkflowSubagentIds(subagentIds, nodes);
  const webhookSecret = randomBytes(32).toString("hex");

  const runInsert = async (
    tx: Pick<typeof db, "select" | "insert" | "update" | "delete">,
  ) => {
    const [inserted] = await tx
      .insert(workflow)
      .values({
        name: validated.name,
        description: validated.description ?? null,
        globalContext: validated.globalContext ?? null,
        modelId: validated.modelId ?? null,
        reasoningEffort: validated.reasoningEffort ?? null,
        tools: validated.tools,
        skillMode: validated.skillMode,
        skillIds: validated.skillIds,
        knowledgeBaseIds: validated.knowledgeBaseIds,
        subagentIds,
        requiresFileUpload: validated.requiresFileUpload,
        canvasConfig: validated.canvasConfig,
        approvalConfig: validated.approvalConfig,
        webhookSecret,
        userId,
      })
      .returning();

    await insertWorkflowGraph(tx, inserted.id, persistedNodes, persistedEdges);
    await syncWorkflowSchedules(tx, inserted.id, persistedNodes);
    return inserted;
  };

  if (allSubagentIds.length > 0) {
    return withSubagentLinkLock(userId, async (tx) => {
      const linkCheck = await validateTargetSubagentIds(
        userId,
        allSubagentIds,
        undefined,
        tx,
      );
      if (!linkCheck.ok) return linkCheck;
      return ok(await runInsert(tx));
    });
  }

  const created = await db.transaction(async (tx) => runInsert(tx));
  return ok(created);
}

/**
 * Updates workflow settings and atomically replaces nodes and edges inside a
 * transaction when `nodes` is provided.
 */
export async function updateWorkflowForUser(
  userId: string,
  id: string,
  data: z.input<typeof updateWorkflowSchema>,
): Promise<Result<WorkflowRow, CommonError>> {
  const parsed = updateWorkflowSchema.safeParse(data);
  if (!parsed.success) {
    const issues = formatZodErrorIssues(parsed.error);
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message: issues[0],
      issues,
    });
  }
  const validated = parsed.data;

  const accessRes = await requireAccess(userId, "workflow", id, "update");
  if (!accessRes.ok) {
    return accessRes;
  }
  const isOwner = accessRes.value.role === "owner";

  const values = buildWorkflowUpdateValues(validated);
  if (!isOwner) {
    const { updatedAt: _updatedAt, ...nonGraphFields } = values;
    const fieldCheck = checkPermittedFields(
      "workflow",
      accessRes.value.role,
      nonGraphFields,
    );
    if (!fieldCheck.ok) {
      return fieldCheck;
    }
  }

  if (validated.nodes !== undefined) {
    const graphCheck = validateWorkflowGraphInput(
      validated.nodes,
      validated.edges ?? [],
    );
    if (!graphCheck.ok) {
      return graphCheck;
    }
    const dupCheck = remapWorkflowGraphIds(
      validated.nodes,
      validated.edges ?? [],
    );
    if (!dupCheck.ok) {
      return dupCheck;
    }
  }

  if (isOwner) {
    if (
      !(await assertWorkflowKbsOwned(
        userId,
        validated.knowledgeBaseIds,
        validated.nodes,
      ))
    ) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "One or more knowledge bases are not accessible",
      });
    }

    if (!(await assertWorkflowAgentsOwned(userId, validated.nodes))) {
      return fail({
        code: ERROR_CODE.FORBIDDEN,
        message: "One or more agents are not accessible",
      });
    }
  }

  const persistUpdate = async (
    tx: SubagentLinkTx,
  ): Promise<Result<WorkflowRow | undefined, CommonError>> => {
    const existingNodes =
      validated.nodes !== undefined
        ? await tx
            .select()
            .from(workflowNode)
            .where(eq(workflowNode.workflowId, id))
        : [];

    if (!isOwner && validated.nodes !== undefined) {
      const refCheck = assertWorkflowNodeReferencesUnchanged(
        existingNodes,
        validated.nodes,
      );
      if (!refCheck.ok) {
        return refCheck;
      }
    }

    let graph:
      | Extract<ReturnType<typeof remapWorkflowGraphIds>, { ok: true }>["value"]
      | undefined;
    if (validated.nodes !== undefined) {
      const existingEdges = await tx
        .select({ id: workflowEdge.id })
        .from(workflowEdge)
        .where(eq(workflowEdge.workflowId, id));
      const candidateNodes = isOwner
        ? validated.nodes
        : restoreStoredHttpHeaders(existingNodes, validated.nodes);
      const remapped = remapWorkflowGraphIds(
        candidateNodes,
        validated.edges ?? [],
        {
          nodeIds: new Set(existingNodes.map((node) => node.id)),
          edgeIds: new Set(existingEdges.map((edge) => edge.id)),
        },
      );
      if (!remapped.ok) return remapped;
      graph = remapped.value;
    }

    const [updated] = await tx
      .update(workflow)
      .set(values)
      .where(
        isOwner
          ? and(eq(workflow.id, id), eq(workflow.userId, userId))
          : eq(workflow.id, id),
      )
      .returning();

    if (!updated) return ok(undefined);

    if (graph) {
      const { nodes: nextNodes, edges: nextEdges } = graph;
      await tx
        .delete(workflowEdge)
        .where(eq(workflowEdge.workflowId, updated.id));
      await tx
        .delete(workflowNode)
        .where(eq(workflowNode.workflowId, updated.id));

      await insertWorkflowGraph(tx, updated.id, nextNodes, nextEdges);
      if (isOwner) {
        await syncWorkflowSchedules(tx, updated.id, nextNodes);
      }
    }

    return ok(updated);
  };

  const allSubagentIds = collectAllWorkflowSubagentIds(
    validated.subagentIds,
    validated.nodes,
  );
  let row: WorkflowRow | undefined;
  if (isOwner && allSubagentIds.length > 0) {
    const txResult = await withSubagentLinkLock(userId, async (tx) => {
      const linkCheck = await validateTargetSubagentIds(
        userId,
        allSubagentIds,
        undefined,
        tx,
      );
      if (!linkCheck.ok) return linkCheck;
      return persistUpdate(tx);
    });
    if (!txResult.ok) return txResult;
    row = txResult.value;
  } else {
    const txResult = await db.transaction(async (tx) => persistUpdate(tx));
    if (!txResult.ok) return txResult;
    row = txResult.value;
  }

  if (!row) {
    return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
  }

  return ok(redactWorkflowForRole(row, isOwner).workflow);
}
