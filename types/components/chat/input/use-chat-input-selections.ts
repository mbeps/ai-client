import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat input selections options.
 *
 * @author Maruf Bepary
 */
export interface ChatInputSelectionsOptions {
  chatId?: string;
  initialSelectedServerIds?: string[];
  initialSelectedTools?: readonly string[] | string[];
  initialSelectedKbs?: string[];
  initialSelectedSkillIds?: string[];
  onKnowledgebaseChange?: (kbIds: string[]) => void;
  initialSubagentsEnabled?: boolean;
  initialSubagentModelId?: string;
  initialSubagentIds?: readonly string[] | string[];
  initialApprovalMode?: ApprovalMode;
  excludedInternalToolIds?: readonly string[];
}
