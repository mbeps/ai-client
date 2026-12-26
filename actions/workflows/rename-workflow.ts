"use server";

import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { workflow } from "@/drizzle/schemas/workflow-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { redactWorkflowForRole } from "@/lib/workflows/redact-workflow-for-role";
import { idField } from "@/schemas/shared-fields";
import { renameWorkflowSchema } from "@/schemas/workflows/workflow";
import type { WorkflowRow } from "@/types/db/workflow-schema";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Renames a workflow owned by the authenticated user.
 */
export const renameWorkflow = defineAction(
  async (
    id: string,
    data: z.infer<typeof renameWorkflowSchema>,
  ): Promise<Result<WorkflowRow, CommonError>> => {
    const session = await requireSession();
    if (!idField.safeParse(id).success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid ID format",
      });
    }
    const parsed = renameWorkflowSchema.safeParse(data);
    if (!parsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: parsed.error.issues[0].message,
      });
    }

    const accessRes = await requireAccess(
      session.user.id,
      "workflow",
      id,
      "update",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const [updated] = await db
      .update(workflow)
      .set({ name: parsed.data.name, updatedAt: new Date() })
      .where(eq(workflow.id, id))
      .returning();

    if (!updated) {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    }

    const isOwner = accessRes.value.role === "owner";
    return ok(redactWorkflowForRole(updated, isOwner).workflow);
  },
);
