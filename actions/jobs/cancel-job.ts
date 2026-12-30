"use server";

import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import {
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { abortChatStream } from "@/lib/chat/abort-chat-stream";
import { chatAbortRegistry } from "@/lib/chat/chat-abort-registry";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { executionAbortRegistry } from "@/lib/inngest/execution-abort-registry";
import { cancelInngestRun } from "@/lib/inngest/run-service/cancel-inngest-run";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import type { CancelJobOptions } from "@/types/actions/jobs/cancel-job";
import type { AppError } from "@/types/error/app-error";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Server Action that cancels an Inngest background job run with dual-layer abort semantics.
 */
export const cancelJob = defineAction(
  async (
    runId: string,
    options?: CancelJobOptions,
  ): Promise<
    Result<
      { success: boolean },
      CommonError | Extract<AppError, { code: "UPSTREAM_HTTP" }>
    >
  > => {
    const session = await requireSession();

    const parsed = z.string().min(1).safeParse(runId);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid runId",
      });
    }
    const validatedId = parsed.data;
    const userId = session.user.id;

    // 1. If this is a chat job, allow owner/editor or the run's initiator to abort.
    if (options?.chatId) {
      const accessResult = await requireAccess(
        userId,
        "chat",
        options.chatId,
        "use",
      );

      if (!accessResult.ok) {
        return accessResult;
      }

      const initiatorUserId = chatAbortRegistry.getInitiatorUserId(
        options.chatId,
      );
      const isOwnerOrEditor =
        accessResult.value.role === "owner" ||
        accessResult.value.role === "editor";
      if (!isOwnerOrEditor && initiatorUserId && initiatorUserId !== userId) {
        return fail({
          code: ERROR_CODE.FORBIDDEN,
          message: "Forbidden",
        });
      }

      const stopped = await abortChatStream(options.chatId, userId);
      if (!stopped.abortedLocally && !stopped.cancelDispatched) {
        return fail({
          code: ERROR_CODE.UPSTREAM_HTTP,
          message: "Stop could not be confirmed. Please try again.",
        });
      }
      if (!options.workflowRunId) {
        return ok({ success: true });
      }
    }

    // 2. If this is a workflow run, verify ownership via owner-scoped update before emitting cancel event
    if (options?.workflowRunId) {
      const cancelledRows = await db
        .update(workflowRun)
        .set({
          status: "failed",
          errorMessage: "Cancelled by user",
        })
        .where(
          and(
            eq(workflowRun.id, options.workflowRunId),
            eq(workflowRun.userId, userId),
            notInArray(workflowRun.status, ["completed", "failed"]),
          ),
        )
        .returning({ id: workflowRun.id });

      if (cancelledRows.length === 0) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Workflow run not found",
        });
      }

      executionAbortRegistry.abort(`workflow:${options.workflowRunId}`);
      await inngest.send({
        name: "workflows/run.cancel",
        data: { runId: options.workflowRunId },
      });
    }

    // 2b. If this is a translation job, verify ownership via owner-scoped update
    if (options?.translationId) {
      const cancelledTranslations = await db
        .update(workflowTranslation)
        .set({
          status: "failed",
          errorMessage: "Cancelled by user",
        })
        .where(
          and(
            eq(workflowTranslation.id, options.translationId),
            eq(workflowTranslation.userId, userId),
            notInArray(workflowTranslation.status, ["completed", "failed"]),
          ),
        )
        .returning({ id: workflowTranslation.id });

      if (cancelledTranslations.length === 0) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Translation job not found",
        });
      }

      executionAbortRegistry.abort(`translation:${options.translationId}`);
      await inngest.send({
        name: "workflows/translate.cancel",
        data: { translationId: options.translationId },
      });
    }

    // 3. Synthesized workflow job IDs (backfilled from DB when Inngest /v2/runs omits
    // custom event IDs) already completed owner-scoped DB cancellation, local abort,
    // and workflows/run.cancel dispatch in step 2; skip the Inngest run lookup which 404s.
    if (
      options?.workflowRunId &&
      validatedId === `workflow-run:${options.workflowRunId}`
    ) {
      return ok({ success: true });
    }

    // 4. For non-chat jobs (e.g. transform, translation, or generic Inngest runs),
    // cancel via Inngest run cancellation API.
    const cancelResult = await cancelInngestRun(validatedId, userId);
    if (!cancelResult.success) {
      return fail({
        code: ERROR_CODE.UPSTREAM_HTTP,
        message: cancelResult.error || "Failed to cancel run",
      });
    }

    return ok({ success: true });
  },
  { allowWhenStorageFull: true },
);
