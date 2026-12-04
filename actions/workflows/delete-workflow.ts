"use server";

import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { attachment, chat, message } from "@/drizzle/schemas/chat-schema";
import { workflow, workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Deletes a workflow owned by the authenticated user (cascading nodes, edges,
 * runs, and builder chats) and sweeps orphaned run and chat S3 attachment keys.
 */
export const deleteWorkflow = defineAction(
  async (id: string): Promise<Result<{ id: string }, CommonError>> => {
    const session = await requireSession();

    const outcome = await db.transaction(async (tx) => {
      const chatKeys = await tx
        .selectDistinct({ key: attachment.key })
        .from(attachment)
        .innerJoin(message, eq(attachment.messageId, message.id))
        .innerJoin(chat, eq(message.chatId, chat.id))
        .where(and(eq(chat.workflowId, id), eq(chat.userId, session.user.id)));

      const runs = await tx
        .select({ id: workflowRun.id })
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
      };
    });

    if (!outcome) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    await sweepOrphanedAttachmentKeys(outcome.keys);

    return ok({ id: outcome.id });
  },
);
