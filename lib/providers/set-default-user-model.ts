import { db } from "@/drizzle/db";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";
import { findOwnedEnabledModel } from "@/lib/providers/find-owned-enabled-model";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { idField } from "@/schemas/shared-fields";
import type { CommonError } from "@/types/error/common-error";
import type { Result } from "@/types/result";

const log = getLogger(["app", "actions", "model"]);

/** Column name on `user_settings` for a chat-capable default model preference. */
type DefaultChatCapableModelColumn =
  | "defaultChatModelId"
  | "defaultKbModelId"
  | "defaultOcrModelId";

const DEFAULT_MODEL_LABELS: Record<DefaultChatCapableModelColumn, string> = {
  defaultChatModelId: "chat",
  defaultKbModelId: "KB",
  defaultOcrModelId: "OCR",
};

/**
 * Sets (or clears when `allowNull` is true) a chat-capable default model
 * preference on `user_settings`, verifying ownership and enabled status.
 *
 * @param userId - Authenticated user ID.
 * @param column - Target `user_settings` default model column.
 * @param modelId - Owned chat-capable model UUID, or `null` when clearing is allowed.
 * @param allowNull - Whether `null` is permitted to clear the preference.
 * @returns Result resolving when the preference is persisted.
 */
export async function setDefaultUserModel(
  userId: string,
  column: DefaultChatCapableModelColumn,
  modelId: string | null,
  allowNull: boolean,
): Promise<Result<void, CommonError>> {
  const validatedModelId = allowNull
    ? idField.nullable().parse(modelId)
    : idField.parse(modelId);

  let resolvedId: string | null = null;

  if (validatedModelId !== null) {
    const model = await findOwnedEnabledModel(userId, validatedModelId, [
      "chat",
      "both",
    ]);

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
      userId,
      [column]: resolvedId,
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: {
        [column]: resolvedId,
        updatedAt: new Date(),
      },
    });

  log.info("Default {kind} model updated (id: {modelId})", {
    kind: DEFAULT_MODEL_LABELS[column],
    modelId: resolvedId,
    userId,
  });

  return ok(undefined);
}
