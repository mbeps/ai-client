import { embedMany } from "ai";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";
import { getLogger } from "@/lib/logger";
import { resolveEmbeddingProvider } from "@/lib/providers/resolve-embedding-provider";
import { PREFIXED_EMBEDDING_MODELS } from "@/lib/rag/prefixed-embedding-models";

const log = getLogger(["app", "rag", "embeddings"]);

/**
 * Batch embeds document chunks using per-user provider. Returns empty array for empty input.
 *
 * @async
 * @param texts - Document chunk texts to embed
 * @param userId - User ID for provider resolution
 * @returns Array of embedding vectors
 * @throws If provider not configured or embedding API fails
 * @author Maruf Bepary
 */
export async function embedDocuments(
  texts: string[],
  userId: string,
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const resolved = await resolveEmbeddingProvider(userId);
  const embeddingModel = resolved.sdkProvider.embeddingModel(resolved.modelId);

  const values = PREFIXED_EMBEDDING_MODELS.has(resolved.modelId)
    ? texts.map((t) => `passage: ${t}`)
    : texts;

  log.debug("Batch embedding {count} texts with model {modelId}", {
    count: texts.length,
    modelId: resolved.modelId,
  });

  // Embedding providers cap the number of values per request; split into
  // batches and concatenate in order.
  const embeddings: number[][] = [];
  for (let i = 0; i < values.length; i += env.EMBEDDING_BATCH_SIZE) {
    const batch = values.slice(i, i + env.EMBEDDING_BATCH_SIZE);
    const result = await embedMany({
      model: embeddingModel,
      values: batch,
      abortSignal: AbortSignal.timeout(RAG_CONFIG.EMBEDDING_TIMEOUT_MS),
    });
    embeddings.push(...result.embeddings);
  }

  log.debug("Generated {count} embeddings across batches", {
    count: embeddings.length,
  });

  return embeddings;
}
