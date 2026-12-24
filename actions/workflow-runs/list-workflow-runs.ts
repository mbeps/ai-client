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
import type { WorkflowRunRow } from "@/types/db/workflow-schema";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Lists recent execution runs for a given workflow owned by the authenticated user.
 */
export const listWorkflowRuns = defineAction(
  async (
    workflowId: string,
  ): Promise<Result<WorkflowRunRow[], CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(workflowId).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }

    const rows = await db
      .select()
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
