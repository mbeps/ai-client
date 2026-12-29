"use server";

import { readRequestSession } from "@/lib/auth/read-request-session";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { listModelsForUser } from "@/lib/providers/list-models-for-user";
import type { ProviderModelType } from "@/types/schemas/providers/provider-registry";

/** Lists models available to the authenticated user. */
export const listModels = defineAction(
  async (filters?: {
    providerId?: string;
    type?: ProviderModelType;
    isEnabled?: boolean;
  }) => {
    const session = await readRequestSession();
    if (!session.ok) return session;
    const result = await listModelsForUser(session.value.user.id, filters);
    if (result.ok) return result;
    const code = result.error.code;
    switch (code) {
      case ERROR_CODE.INVALID_INPUT:
      case ERROR_CODE.INTERNAL:
        return result;
      default:
        code satisfies never;
        throw new TypeError("Unhandled model listing failure");
    }
  },
);
