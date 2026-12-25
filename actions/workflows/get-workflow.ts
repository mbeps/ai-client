"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import {
  workflow,
  workflowEdge,
  workflowNode,
} from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";
import type { SharedAccess } from "@/types/sharing/shared-access";
import type { WorkflowWithGraph } from "@/types/workflows/workflow";

/**
 * Retrieves a workflow accessible to the authenticated user (owned or shared)
 * along with its DAG nodes and edges. Secrets (`webhookSecret`) are stripped for non-owners.
 */
export const getWorkflow = defineAction(
  async (id: string): Promise<Result<WorkflowWithGraph, CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(id).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }

    const accessRes = await requireAccess(
      session.user.id,
      "workflow",
      id,
      "read",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const [row] = await db.select().from(workflow).where(eq(workflow.id, id));

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    const isOwner = accessRes.value.role === "owner";
    const [nodeRows, edgeRows, ownerRows] = await Promise.all([
      db.select().from(workflowNode).where(eq(workflowNode.workflowId, row.id)),
      db.select().from(workflowEdge).where(eq(workflowEdge.workflowId, row.id)),
      isOwner
        ? Promise.resolve([])
        : db
            .select({ name: user.name })
            .from(user)
            .where(eq(user.id, accessRes.value.ownerId)),
    ]);

    const access: SharedAccess | undefined = isOwner
      ? undefined
      : {
          role: accessRes.value.role,
          ownerId: accessRes.value.ownerId,
          ownerName: ownerRows[0]?.name ?? "Unknown",
        };

    const nodes = nodeRows.map((n) => ({
      id: n.id,
      type: n.type,
      name: n.name,
      position: n.position,
      data: n.data,
    }));

    return ok({
      id: row.id,
      userId: row.userId,
      name: row.name,
      description: row.description ?? "",
      globalContext: row.globalContext ?? undefined,
      modelId: row.modelId ?? undefined,
      reasoningEffort: row.reasoningEffort ?? null,
      tools: row.tools ?? [],
      skillMode: row.skillMode,
      skillIds: row.skillIds ?? [],
      knowledgeBaseIds: row.knowledgeBaseIds ?? [],
      subagentIds: row.subagentIds ?? [],
      requiresFileUpload: row.requiresFileUpload,
      canvasConfig: row.canvasConfig,
      approvalConfig: row.approvalConfig,
      webhookSecret: isOwner ? row.webhookSecret : null,
      nodeCount: nodes.length,
      hasManualTrigger: nodes.some((n) => n.type === "manual_trigger"),
      hasWebhookTrigger: nodes.some((n) => n.type === "webhook_trigger"),
      hasScheduleTrigger: nodes.some((n) => n.type === "schedule_trigger"),
      access,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
      nodes,
      edges: edgeRows.map((e) => ({
        id: e.id,
        sourceNodeId: e.sourceNodeId,
        targetNodeId: e.targetNodeId,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      })),
    });
  },
);
