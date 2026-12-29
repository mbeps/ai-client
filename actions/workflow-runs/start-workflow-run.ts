"use server";

import { and, eq } from "drizzle-orm";
import { env } from "@/config/env";
import { db } from "@/drizzle/db";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { maskInternalError } from "@/lib/error/mask-internal-error";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Dispatches a persisted pending run with a stable delivery ID `workflows/execute.run` to Inngest.
 */
export const startWorkflowRunAction = defineAction(
  async (runId: string): Promise<Result<{ success: boolean }, CommonError>> => {
    const session = await requireSession();
    const { allowed, retryAfterSeconds } = checkRateLimit(
      `workflow-run:${session.user.id}`,
      env.RATE_LIMIT_CHAT_RPM,
    );
    if (!allowed) {
      return fail({
        code: ERROR_CODE.RATE_LIMIT,
        message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      });
    }
    if (!idField.safeParse(runId).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }

    const owned = and(
      eq(workflowRun.id, runId),
      eq(workflowRun.userId, session.user.id),
    );
    const [run] = await db
      .select({
        workflowId: workflowRun.workflowId,
        status: workflowRun.status,
        triggerType: workflowRun.triggerType,
      })
      .from(workflowRun)
      .where(owned);
    if (!run) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Workflow run not found",
      });
    }
    if (run.status !== "pending" || run.triggerType !== "manual")
      return ok({ success: true });

    try {
      await inngest.send({
        id: `workflow-run:${runId}`,
        name: "workflows/execute.run",
        data: {
          runId,
          workflowId: run.workflowId,
          userId: session.user.id,
        },
      });
    } catch {
      const failure = maskInternalError("confirm workflow execution dispatch");
      return fail({
        ...failure,
        message: `Workflow dispatch could not be confirmed. (Ref: ${failure.ref})`,
      });
    }

    try {
      // Acknowledgement cannot move a run backwards if the worker started first.
      await db
        .update(workflowRun)
        .set({ status: "running", updatedAt: new Date() })
        .where(and(owned, eq(workflowRun.status, "pending")));
    } catch {
      maskInternalError("record workflow dispatch acknowledgement");
    }

    return ok({ success: true });
  },
);
