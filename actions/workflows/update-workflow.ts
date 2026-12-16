"use server";

import type { z } from "zod";
import type { WorkflowRow } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { updateWorkflowForUser } from "@/lib/workflows/workflow-service";
import { idField } from "@/schemas/shared-fields";
import type { updateWorkflowSchema } from "@/schemas/workflows/workflow";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Updates workflow settings and atomically replaces nodes and edges inside a transaction when provided.
 */
export const updateWorkflow = defineAction(
  async (
    id: string,
    data: z.input<typeof updateWorkflowSchema>,
  ): Promise<Result<WorkflowRow, CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(id).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }
    return updateWorkflowForUser(session.user.id, id, data);
  },
);
