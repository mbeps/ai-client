import type { SQL } from "drizzle-orm";

/**
 * Configuration for resolving a default chat or embedding provider.
 */
export interface ResolveDefaultProviderConfig {
  settingsKey: "defaultChatModelId" | "defaultEmbeddingModelId";
  modelTypes: readonly ("chat" | "embedding" | "both")[];
  kindLabel: "chat" | "embedding";
  fallbackFilters?: SQL[];
}
