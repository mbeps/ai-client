import type { Attachment } from "@/types/attachment/attachment";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { Message } from "@/types/message/message";

/**
 * Represents context category breakdown.
 *
 * @author Maruf Bepary
 */
export interface ContextCategoryBreakdown {
  systemInstructions: number;
  toolDefinitions: number;
  skills: number;
  messages: number;
  files: number;
  toolResults: number;
  draft: number;
}

/**
 * Represents context usage result.
 *
 * @author Maruf Bepary
 */
export interface ContextUsageResult {
  totalTokens: number;
  maxTokens: number;
  percentage: number;
  displayPercentage: string;
  breakdown: ContextCategoryBreakdown;
  isNearLimit: boolean;
  isExceeded: boolean;
}

/**
 * Represents calculate context params.
 *
 * @author Maruf Bepary
 */
export interface CalculateContextParams {
  thread?: Message[];
  selectedModel?: UserModelOption;
  input?: string;
  draftAttachments?: Attachment[];
  systemPrompt?: string;
  toolNames?: string[];
  mcpServerCount?: number;
  /** Estimated tokens for fully-injected selected skill content (content + bundled files). */
  selectedSkillTokens?: number;
  /** Number of available skills listed in the catalog (lightweight progressive disclosure). */
  availableSkillCount?: number;
  /** Estimated tokens for injected user memories when memory is enabled. */
  memoryTokens?: number;
  /** Estimated tokens for active canvas artifacts injected into system prompt. */
  activeCanvasTokens?: number;
}
