import { embed } from "ai";
import { RAG_CONFIG } from "@/config/rag";
import { resolveEmbeddingProvider } from "@/lib/providers/resolve-embedding-provider";
import { PREFIXED_EMBEDDING_MODELS } from "@/lib/rag/prefixed-embedding-models";

/**
 * Embeds a search query using per-user provider with optional model-specific prefixes.
 *
 * @async
 * @param text - Search query text to embed
 * @param userId - User ID for provider resolution
 * @returns Embedding vector
 * @throws If provider not configured or embedding API fails
 * @author Maruf Bepary
 */
export async function embedQuery(
  text: string,
  userId: string,
  abortSignal?: AbortSignal,
): Promise<number[]> {
  const resolved = await resolveEmbeddingProvider(userId);
  const embeddingModel = resolved.sdkProvider.embeddingModel(resolved.modelId);

  const value = PREFIXED_EMBEDDING_MODELS.has(resolved.modelId)
    ? `query: ${text}`
    : text;

  const timeoutSignal = AbortSignal.timeout(RAG_CONFIG.EMBEDDING_TIMEOUT_MS);
  const signal = abortSignal
    ? AbortSignal.any([abortSignal, timeoutSignal])
    : timeoutSignal;

  const { embedding } = await embed({
    model: embeddingModel,
    value,
    abortSignal: signal,
  });
  return embedding;
}
