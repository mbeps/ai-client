"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { attachment } from "@/drizzle/schemas/chat-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { sweepOrphanedAttachmentKeys } from "@/lib/storage/sweep-orphaned-attachment-keys";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const cleanupUnclaimedIdsSchema = z.array(idField).max(20);

/**
 * Deletes unclaimed workflow-run input attachments owned by the user (where
 * `workflowRunId` and `messageId` are both null) and sweeps their S3 keys.
 */
export const cleanupUnclaimedWorkflowInputs = defineAction(
  async (
    ids: string[],
  ): Promise<Result<{ deletedIds: string[] }, CommonError>> => {
    const session = await requireSession();

    const parsed = cleanupUnclaimedIdsSchema.safeParse(ids);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid attachment IDs",
      });
    }

    const uniqueIds = [...new Set(parsed.data)];
    if (uniqueIds.length === 0) {
      return ok({ deletedIds: [] });
    }

    const deleted = await db
      .delete(attachment)
      .where(
        and(
          inArray(attachment.id, uniqueIds),
          eq(attachment.userId, session.user.id),
          isNull(attachment.workflowRunId),
          isNull(attachment.messageId),
        ),
      )
      .returning({ id: attachment.id, key: attachment.key });

    if (deleted.length > 0) {
      await sweepOrphanedAttachmentKeys(deleted.map((row) => row.key));
    }

    return ok({ deletedIds: deleted.map((row) => row.id) });
  },
  { allowWhenStorageFull: true },
);
