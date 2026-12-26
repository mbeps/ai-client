"use server";

import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { setDefaultUserModel } from "@/lib/providers/set-default-user-model";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

/**
 * Sets the default chat model for the authenticated user.
 * Updates or inserts the user's settings record with the specified model ID.
 * Validates that the model supports chat capability (modelType includes "chat" or "both").
 * Runs on server only — invoked from client via Server Action.
 *
 * @param modelId - UUID of a chat-capable model to set as default; must be owned by the authenticated user.
 * @returns Result resolving when default chat model is set.
 * @author Maruf Bepary
 */
export const setDefaultChatModel = defineAction(
  async (modelId: string): Promise<Result<void, CommonError>> => {
    const session = await requireSession();
    return setDefaultUserModel(
      session.user.id,
      "defaultChatModelId",
      modelId,
      false,
    );
  },
);
