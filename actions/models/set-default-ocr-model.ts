"use server";

import { db } from "@/drizzle/db";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { requireSession } from "@/lib/auth/require-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { getLogger } from "@/lib/logger";
import { findOwnedEnabledModel } from "@/lib/providers/find-owned-enabled-model";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "model"]);

/**
 * Sets or clears the default OCR model for scanned PDF extraction.
 * When cleared (`null`), OCR fallback is disabled and never falls back to KB or chat models.
 *
 * @param modelId - UUID of an owned chat-capable model, or `null` to clear
 * @returns Result resolving when the default OCR model preference is saved
 * @author Maruf Bepary
 */
export const setDefaultOcrModel = defineAction(
  async (modelId: string | null): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    const validatedModelId = idField.nullable().parse(modelId);
    let resolvedId: string | null = null;

    if (validatedModelId !== null) {
      const model = await findOwnedEnabledModel(
        session.user.id,
        validatedModelId,
        ["chat", "both"],
      );

      if (!model) {
        return fail({
          code: ERROR_CODE.NOT_FOUND,
          message: "Not Found",
        });
      }
      resolvedId = model.id;
    }

    await db
      .insert(userSettings)
      .values({
        userId: session.user.id,
        defaultOcrModelId: resolvedId,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          defaultOcrModelId: resolvedId,
          updatedAt: new Date(),
        },
      });

    log.info("Default OCR model updated (id: {modelId})", {
      modelId: resolvedId,
      userId: session.user.id,
    });

    return ok(undefined);
  },
);
