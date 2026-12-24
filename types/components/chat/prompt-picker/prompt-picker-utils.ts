import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";
import type { PromptMode } from "@/types/prompt/prompt";

/**
 * Represents a categorized group of prompt items.
 *
 * @author Maruf Bepary
 */
export interface PromptGroup {
  id: string;
  name: string;
  isInternal: boolean;
  items: MentionPromptItem[];
}

/**
 * Context determining which prompts can be accessed in a given chat scope.
 */
export interface PromptScopeContext {
  projectId?: string | null;
  agentId?: string | null;
  promptMode?: PromptMode;
  allowedPromptIds?: string[];
}
