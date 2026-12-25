"use server";

import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/drizzle/db";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { formatZodErrorIssues } from "@/lib/error/format-zod-issues";
import { defineAction } from "@/lib/factories/define-action";
import { checkPermittedFields } from "@/lib/permissions/check-permitted-fields";
import { requireAccess } from "@/lib/permissions/require-access";
import { findOwnedEnabledModel } from "@/lib/providers/find-owned-enabled-model";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { updateKnowledgebaseSchema } from "@/schemas/knowledgebase/knowledgebase";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";
import type { Result } from "@/types/result";

/**
 * Updates an existing knowledge base with partial field updates (name, description, metadataModelId).
 * Validates inputs first, authenticates once, and validates ownership and enabled status
 * of `metadataModelId` when provided before updating the record.
 *
 * @param id - UUID of the knowledge base to update; must be owned by the authenticated user.
 * @param data - Partial knowledge base update object.
 * @returns Result wrapping the updated knowledge base record.
 * @author Maruf Bepary
 */
export const updateKnowledgebase = defineAction(
  async (
    id: string,
    data: z.infer<typeof updateKnowledgebaseSchema>,
  ): Promise<Result<KnowledgebaseRow, CommonError>> => {
    const idParsed = idField.safeParse(id);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid knowledge base ID format",
      });
    }
    const validatedId = idParsed.data;

    const dataParsed = updateKnowledgebaseSchema.safeParse(data);
    if (!dataParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: dataParsed.error.issues[0].message,
        issues: formatZodErrorIssues(dataParsed.error),
      });
    }
    const validatedData = dataParsed.data;

    const updateValues: Record<string, unknown> = {};
    if (validatedData.name !== undefined)
      updateValues.name = validatedData.name;
    if (validatedData.description !== undefined) {
      updateValues.description = validatedData.description;
    }
    if (validatedData.metadataModelId !== undefined) {
      updateValues.metadataModelId = validatedData.metadataModelId;
    }

    if (Object.keys(updateValues).length === 0) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "No fields provided to update",
      });
    }

    const session = await requireSession();

    const access = await requireAccess(
      session.user.id,
      "knowledgebase",
      validatedId,
      "update",
    );
    if (!access.ok) {
      return access;
    }

    const fieldsCheck = checkPermittedFields(
      "knowledgebase",
      access.value.role,
      updateValues,
    );
    if (!fieldsCheck.ok) {
      return fieldsCheck;
    }

    if (validatedData.metadataModelId) {
      const model = await findOwnedEnabledModel(
        session.user.id,
        validatedData.metadataModelId,
        ["chat", "both"],
      );
      if (!model) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }
    }

    updateValues.updatedAt = new Date();

    const [row] = await db
      .update(knowledgebase)
      .set(updateValues)
      .where(eq(knowledgebase.id, validatedId))
      .returning();

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(row as KnowledgebaseRow);
  },
);
