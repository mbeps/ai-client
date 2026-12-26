"use server";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { WorkflowRunSummaryRow } from "@/types/db/workflow-schema";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Lists recent execution runs for a given workflow owned by the authenticated user.
 * Projects summary columns only, omitting large JSONB blobs (`initialData`, `nodeStates`, `contextData`).
 */
export const listWorkflowRuns = defineAction(
  async (
    workflowId: string,
  ): Promise<Result<WorkflowRunSummaryRow[], CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(workflowId).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }

    const rows = await db
      .select({
        id: workflowRun.id,
        workflowId: workflowRun.workflowId,
        userId: workflowRun.userId,
        triggerType: workflowRun.triggerType,
        status: workflowRun.status,
        currentNodeId: workflowRun.currentNodeId,
        dryRun: workflowRun.dryRun,
        inputAttachmentIds: workflowRun.inputAttachmentIds,
        outputAttachmentIds: workflowRun.outputAttachmentIds,
        errorMessage: workflowRun.errorMessage,
        createdAt: workflowRun.createdAt,
        updatedAt: workflowRun.updatedAt,
      })
      .from(workflowRun)
      .where(
        and(
          eq(workflowRun.workflowId, workflowId),
          eq(workflowRun.userId, session.user.id),
        ),
      )
      .orderBy(desc(workflowRun.createdAt))
      .limit(100);

    return ok(rows);
  },
);
