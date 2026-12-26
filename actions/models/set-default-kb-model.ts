"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { setDefaultUserModel } from "@/lib/providers/set-default-user-model";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Sets or clears the default knowledge base ingestion model for the authenticated user.
 * When cleared (`null`), KB metadata and relation generation inherit the user's Default Chat Model.
 *
 * @param modelId - UUID of an owned chat-capable model, or `null` to inherit Default Chat Model
 * @returns Result resolving when the default KB model preference is saved
 * @author Maruf Bepary
 */
export const setDefaultKbModel = defineAction(
  async (modelId: string | null): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    return setDefaultUserModel(
      session.user.id,
      "defaultKbModelId",
      modelId,
      true,
    );
  },
);
