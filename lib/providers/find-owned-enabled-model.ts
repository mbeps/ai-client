import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { aiProvider } from "@/drizzle/schemas/ai-provider-schema";
import type { ProviderModelType } from "@/types/schemas/providers/provider-registry";

/**
 * Finds an enabled AI model owned by the given user whose parent provider is
 * also enabled and whose `modelType` matches one of the requested types.
 *
 * @param userId - Authenticated user ID
 * @param modelId - Model record UUID
 * @param types - Allowed model types (`chat`, `embedding`, `both`)
 * @returns `{ id }` if found and enabled, otherwise `null`
 * @author Maruf Bepary
 */
export async function findOwnedEnabledModel(
  userId: string,
  modelId: string,
  types: readonly ProviderModelType[],
): Promise<{ id: string } | null> {
  if (types.length === 0) {
    return null;
  }

  const [row] = await db
    .select({ id: aiModel.id })
    .from(aiModel)
    .innerJoin(aiProvider, eq(aiModel.providerId, aiProvider.id))
    .where(
      and(
        eq(aiModel.id, modelId),
        eq(aiModel.userId, userId),
        eq(aiModel.isEnabled, true),
        eq(aiProvider.isEnabled, true),
        inArray(aiModel.modelType, [...types]),
      ),
    )
    .limit(1);

  return row ?? null;
}
