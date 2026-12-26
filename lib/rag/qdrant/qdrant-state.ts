import { QdrantClient } from "@qdrant/js-client-rest";
import { env } from "@/config/env";
import { RAG_CONFIG } from "@/config/rag";

/** Shared client and caches for Qdrant operations. */
export const qdrantState = {
  client: null as QdrantClient | null,
  verifiedCollections: new Set<string>(),
  bm25UnsupportedCollections: new Set<string>(),
  pendingCollectionEnsures: new Map<string, Promise<string>>(),
  getClient(): QdrantClient {
    if (!this.client) {
      this.client = new QdrantClient({
        url: env.QDRANT_URL,
        apiKey: env.QDRANT_API_KEY || undefined,
        timeout: RAG_CONFIG.QDRANT_TIMEOUT_MS,
        checkCompatibility: false,
      });
    }
    return this.client;
  },
  isDisabled(): boolean {
    return env.RAG_MODE === "file_read" || !env.QDRANT_URL;
  },
};
