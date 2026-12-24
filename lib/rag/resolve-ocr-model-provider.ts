import { eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { aiModel } from "@/drizzle/schemas/ai-model-schema";
import { userSettings } from "@/drizzle/schemas/user-settings-schema";
import { fetchProviderWithModel } from "@/lib/chat/fetch-provider-with-model";
import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { getLogger } from "@/lib/logger";
import type { ResolvedProvider } from "@/types/provider/resolved-provider";

const log = getLogger(["app", "rag", "ocr"]);

const OCR_MODEL_MISSING_MESSAGE =
  "No Default OCR Model configured. Set one in Settings → Providers.";

const OCR_MODEL_UNAVAILABLE_MESSAGE =
  "Configured Default OCR Model is disabled or unavailable. Check Settings → Providers.";

/**
 * Resolves the explicitly configured OCR model provider for a user.
 * Never falls back to `defaultKbModelId` or `defaultChatModelId` to avoid
 * silently billing expensive chat models during scanned PDF ingestion.
 *
 * @param userId - Authenticated owner user ID
 * @returns Resolved provider ready for PDF OCR generation
 * @throws {RagExtractionEmptyError} When no OCR model is configured or the configured model cannot be resolved
 * @author Maruf Bepary
 */
export async function resolveOcrModelProvider(
  userId: string,
): Promise<ResolvedProvider> {
  const [settings] = await db
    .select({ defaultOcrModelId: userSettings.defaultOcrModelId })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));

  const modelId = settings?.defaultOcrModelId;
  if (!modelId) {
    throw new RagExtractionEmptyError(OCR_MODEL_MISSING_MESSAGE);
  }

  try {
    return await fetchProviderWithModel(userId, { recordId: modelId }, [
      inArray(aiModel.modelType, ["chat", "both"]),
    ]);
  } catch (err) {
    log.warn("Failed to resolve default OCR model (id: {modelId}): {error}", {
      modelId,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new RagExtractionEmptyError(OCR_MODEL_UNAVAILABLE_MESSAGE);
  }
}
