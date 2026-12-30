"use server";

import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { sanitizeUiStateRecord } from "@/lib/generative-ui/template-utils";
import { inngest } from "@/lib/inngest/client";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { approveWorkflowRunSchema } from "@/schemas/workflows/workflow";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Submits human review or tool-call approval decisions for a paused workflow run.
 */
export const approveWorkflowRunAction = defineAction(
  async (
    input: z.input<typeof approveWorkflowRunSchema>,
  ): Promise<Result<{ success: boolean }, CommonError>> => {
    const session = await requireSession();
    const parsed = approveWorkflowRunSchema.safeParse(input);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }
    const {
      runId,
      nodeId,
      gateId,
      approved,
      stopRun,
      feedback,
      userInput,
      toolDecisions,
    } = parsed.data;

    const [row] = await db
      .select({
        id: workflowRun.id,
        status: workflowRun.status,
        currentNodeId: workflowRun.currentNodeId,
        nodeStates: workflowRun.nodeStates,
      })
      .from(workflowRun)
      .where(
        and(eq(workflowRun.id, runId), eq(workflowRun.userId, session.user.id)),
      );

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Workflow run not found",
      });
    }

    if (stopRun === true && row.status !== "awaiting_tool_approval") {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "stopRun is only valid for tool approval gates",
      });
    }

    if (
      (row.status !== "awaiting_review" &&
        row.status !== "awaiting_tool_approval") ||
      row.currentNodeId !== nodeId
    ) {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "Workflow run is not awaiting approval for this node",
      });
    }

    const activeNodeState = row.nodeStates?.[nodeId];
    const activeGateId = activeNodeState?.gateId;
    if (stopRun === true && !gateId) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "gateId is required when stopping a tool approval gate",
      });
    }
    if (!activeGateId || (gateId && gateId !== activeGateId)) {
      return fail({
        code: ERROR_CODE.CONFLICT,
        message: "Approval gate has expired or already been resolved",
      });
    }

    if (stopRun === true) {
      if (approved !== false) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "stopRun requires approved to be false",
        });
      }
      if (toolDecisions?.some((d) => d.approved)) {
        return fail({
          code: ERROR_CODE.INVALID_INPUT,
          message: "stopRun cannot include positive tool decisions",
        });
      }
    }

    if (row.status === "awaiting_tool_approval") {
      const pendingApprovals = activeNodeState?.pendingToolApprovals ?? [];
      if (pendingApprovals.length > 0 && (approved || toolDecisions)) {
        const submittedDecisions = toolDecisions ?? [];
        const pendingIds = new Set(pendingApprovals.map((p) => p.approvalId));
        const decisionIds = new Set(
          submittedDecisions.map((d) => d.approvalId),
        );
        const allUnique = decisionIds.size === submittedDecisions.length;
        const allMatched =
          allUnique &&
          pendingIds.size === decisionIds.size &&
          [...pendingIds].every((id) => decisionIds.has(id));
        if (!allMatched) {
          return fail({
            code: ERROR_CODE.INVALID_INPUT,
            message:
              "Tool approval decisions must match all pending tool calls",
          });
        }
      }
    }

    const sanitizedUserInput = userInput
      ? sanitizeUiStateRecord(userInput)
      : undefined;

    await inngest.send({
      id: `wf-approval:${runId}:${nodeId}:${activeGateId}`,
      name: "workflows/run.approved",
      data: {
        runId,
        nodeId,
        gateId: activeGateId,
        approved,
        ...(stopRun === true ? { stopRun: true } : {}),
        feedback,
        userInput: sanitizedUserInput,
        toolDecisions,
      },
    });

    return ok({ success: true });
  },
);
