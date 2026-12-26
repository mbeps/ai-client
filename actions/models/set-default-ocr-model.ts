"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { setDefaultUserModel } from "@/lib/providers/set-default-user-model";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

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
    return setDefaultUserModel(
      session.user.id,
      "defaultOcrModelId",
      modelId,
      true,
    );
  },
);
