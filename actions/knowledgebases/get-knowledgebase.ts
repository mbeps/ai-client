"use server";

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { user } from "@/drizzle/schemas/auth-schema";
import { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { requireAccess } from "@/lib/permissions/require-access";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";
import type { Result } from "@/types/result";

/**
 * Fetches a single knowledge base with its metadata and index status for the authenticated user
 * or a grantee with read access. Shared rows include `access`.
 *
 * @param id - UUID of the knowledge base to retrieve.
 * @returns Result containing the knowledge base record with name, description, and index status.
 * @see listKnowledgebases to fetch all knowledge bases.
 * @see listDocuments to fetch documents in this knowledge base.
 * @author Maruf Bepary
 */
export const getKnowledgebase = defineAction(
  async (id: string): Promise<Result<KnowledgebaseRow, CommonError>> => {
    const idParsed = idField.safeParse(id);
    if (!idParsed.success) {
      return fail({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid knowledge base ID",
      });
    }

    const session = await requireSession();

    const accessRes = await requireAccess(
      session.user.id,
      "knowledgebase",
      id,
      "read",
    );
    if (!accessRes.ok) {
      return accessRes;
    }

    const [row] = await db
      .select({
        id: knowledgebase.id,
        userId: knowledgebase.userId,
        name: knowledgebase.name,
        description: knowledgebase.description,
        metadataModelId: knowledgebase.metadataModelId,
        indexStatus: knowledgebase.indexStatus,
        lastIndexedAt: knowledgebase.lastIndexedAt,
        createdAt: knowledgebase.createdAt,
        updatedAt: knowledgebase.updatedAt,
      })
      .from(knowledgebase)
      .where(eq(knowledgebase.id, id))
      .limit(1);

    if (!row) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    if (accessRes.value.role !== "owner") {
      const [owner] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, accessRes.value.ownerId))
        .limit(1);
      return ok({
        ...row,
        access: {
          role: accessRes.value.role,
          ownerId: accessRes.value.ownerId,
          ownerName: owner?.name ?? "Deleted user",
        },
      });
    }

    return ok(row);
  },
);
