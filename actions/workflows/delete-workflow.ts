"use server";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { workflow, workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { inngest } from "@/lib/inngest/client";
import { getLogger } from "@/lib/logger";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "workflows", "delete-workflow"]);
const ACTIVE_RUN_STATUSES = new Set([
  "pending",
  "running",
  "awaiting_review",
  "awaiting_tool_approval",
]);

/**
 * Deletes a workflow owned by the authenticated user (cascading nodes, edges,
 * runs, and builder chats) and sweeps orphaned run and chat S3 attachment keys.
 */
export const deleteWorkflow = defineAction(
  async (id: string): Promise<Result<{ id: string }, CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(id).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }

    const outcome = await db.transaction(async (tx) => {
      const chatKeys = await tx
        .selectDistinct({ key: attachment.key })
        .from(attachment)
        .innerJoin(message, eq(attachment.messageId, message.id))
        .innerJoin(chat, eq(message.chatId, chat.id))
        .where(and(eq(chat.workflowId, id), eq(chat.userId, session.user.id)));

      const runs = await tx
        .select({ id: workflowRun.id, status: workflowRun.status })
        .from(workflowRun)
        .where(
          and(
            eq(workflowRun.workflowId, id),
            eq(workflowRun.userId, session.user.id),
          ),
        );

      let runKeys: string[] = [];
      if (runs.length > 0) {
        const deletedRunAtts = await tx
          .delete(attachment)
          .where(
            and(
              inArray(
                attachment.workflowRunId,
                runs.map((r) => r.id),
              ),
              eq(attachment.userId, session.user.id),
            ),
          )
          .returning({ key: attachment.key });
        runKeys = deletedRunAtts.map((a) => a.key);
      }

      const deleted = await tx
        .delete(workflow)
        .where(and(eq(workflow.id, id), eq(workflow.userId, session.user.id)))
        .returning({ id: workflow.id });

      if (deleted.length === 0) {
        return null;
      }

      return {
        id: deleted[0].id,
        keys: [...chatKeys.map((k) => k.key), ...runKeys],
        activeRunIds: runs
          .filter((r) => ACTIVE_RUN_STATUSES.has(r.status))
          .map((r) => r.id),
      };
    });

    if (!outcome) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    if (outcome.activeRunIds.length > 0) {
      await inngest
        .send(
          outcome.activeRunIds.map((runId) => ({
            name: "workflows/run.cancel",
            data: { runId },
          })),
        )
        .catch((err) => {
          log.warn("Failed to emit workflow run cancellation events", {
            workflowId: outcome.id,
            runIds: outcome.activeRunIds,
            error: err instanceof Error ? err.message : String(err),
          });
        });
    }

    await sweepOrphanedAttachmentKeys(outcome.keys);

    return ok({ id: outcome.id });
  },
  { allowWhenStorageFull: true },
);
