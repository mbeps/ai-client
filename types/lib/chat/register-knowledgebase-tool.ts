import type { LanguageModel } from "ai";

/**
 * Configuration options for the isolated Knowledge Base subagent.
 * Enables the orchestrator to pass the resolved chat or worker model and context
 * limits down to the isolated research loop.
 *
 * @author Maruf Bepary
 */
export interface KnowledgebaseSubagentConfig {
  /** Language model instance used to power the internal subagent tool loop. */
  model?: LanguageModel;
  /** Maximum token context window of the model for context budget enforcement. */
  contextWindow?: number;
  /** Owner-configured KB IDs already authorized via parent project/agent/chat config. */
  trustedConfigKbIds?: readonly string[];
}
