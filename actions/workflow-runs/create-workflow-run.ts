"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { workflowRun } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { createWorkflowRunSchema } from "@/schemas/workflows/workflow";
import type { WorkflowRunRow } from "@/types/db/workflow-schema";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Error thrown when claiming input attachments inside the run-creation transaction
 * fails due to a concurrent update or deletion.
 */
class AttachmentClaimConflictError extends Error {
  constructor() {
    super("One or more input attachments are no longer available");
  }
}

/**
 * Creates a new pending manual workflow run owned by the authenticated user
 * and links any owned, unattached input attachments to the run atomically.
 */
export const createWorkflowRun = defineAction(
  async (
    data: z.input<typeof createWorkflowRunSchema>,
  ): Promise<Result<WorkflowRunRow, CommonError>> => {
    const session = await requireSession();
    const parsed = createWorkflowRunSchema.safeParse(data);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }
    const validated = parsed.data;

    const accessRes = await requireAccess(
      session.user.id,
      "workflow",
      validated.workflowId,
      "use",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const uniqueAttachmentIds = [...new Set(validated.inputAttachmentIds)];

    try {
      const result = await db.transaction(async (tx) => {
        if (uniqueAttachmentIds.length > 0) {
          const ownedAttachments = await tx
            .select({ id: attachment.id })
            .from(attachment)
            .where(
              and(
                inArray(attachment.id, uniqueAttachmentIds),
                eq(attachment.userId, session.user.id),
                isNull(attachment.messageId),
                isNull(attachment.workflowRunId),
              ),
            );

          if (ownedAttachments.length !== uniqueAttachmentIds.length) {
            return fail<CommonError>({
              code: ERROR_CODE.NOT_FOUND,
              message: "One or more input attachments were not found",
            });
          }
        }

        const [row] = await tx
          .insert(workflowRun)
          .values({
            workflowId: validated.workflowId,
            userId: session.user.id,
            triggerType: "manual",
            status: "pending",
            dryRun: validated.dryRun,
            initialData: validated.initialData ?? {},
            nodeStates: {},
            contextData: {},
            inputAttachmentIds: uniqueAttachmentIds,
            outputAttachmentIds: [],
          })
          .returning();

        if (uniqueAttachmentIds.length > 0) {
          const updatedAttachments = await tx
            .update(attachment)
            .set({ workflowRunId: row.id })
            .where(
              and(
                inArray(attachment.id, uniqueAttachmentIds),
                eq(attachment.userId, session.user.id),
                isNull(attachment.messageId),
                isNull(attachment.workflowRunId),
              ),
            )
            .returning({ id: attachment.id });

          if (updatedAttachments.length !== uniqueAttachmentIds.length) {
            throw new AttachmentClaimConflictError();
          }
        }

        return ok(row);
      });

      return result;
    } catch (error) {
      if (error instanceof AttachmentClaimConflictError) {
        return fail({
          code: ERROR_CODE.CONFLICT,
          message: "One or more input attachments are no longer available",
        });
      }
      throw error;
    }
  },
);
