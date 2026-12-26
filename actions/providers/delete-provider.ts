"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import { requireSession } from "@/lib/auth/require-session";
import { unbindDeletedModelRefs } from "@/lib/db/unbind-array-refs/unbind-deleted-model-refs";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Deletes an AI provider configuration and all associated models for the authenticated user,
 * transactionally unbinding any orphaned model references from agents, workflows, and nodes.
 *
 * @param providerId - UUID of the provider to delete; must be owned by the authenticated user.
 * @returns Result resolving when provider is deleted.
 * @author Maruf Bepary
 */
export const deleteProvider = defineAction(
  async (providerId: string): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    const validatedProviderId = idField.parse(providerId);

    const wasDeleted = await db.transaction(async (tx) => {
      // Snapshot models before cascade delete removes ai_model rows so unbindDeletedModelRefs
      // can check if any other provider still supplies the same modelId slug.
      const providerModels = await tx
        .select({ id: aiModel.id, modelId: aiModel.modelId })
        .from(aiModel)
        .where(
          and(
            eq(aiModel.providerId, validatedProviderId),
            eq(aiModel.userId, session.user.id),
          ),
        );

      const [deleted] = await tx
        .delete(aiProvider)
        .where(
          and(
            eq(aiProvider.id, validatedProviderId),
            eq(aiProvider.userId, session.user.id),
          ),
        )
        .returning({ id: aiProvider.id });

      if (!deleted) {
        return false;
      }

      await unbindDeletedModelRefs(tx, session.user.id, providerModels);
      return true;
    });

    if (!wasDeleted) {
      return fail({
        code: ERROR_CODE.NOT_FOUND,
        message: "Not Found",
      });
    }

    return ok(undefined);
  },
);
