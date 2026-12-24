import type { RagMode } from "@/types/config/env";

/**
 * Knowledge Base RAG mode configuration exposed to client pages.
 *
 * @author Maruf Bepary
 */
export type RagConfig = {
  ragMode: RagMode;
  requiresEmbedding: boolean;
  ocrEnabled: boolean;
};
