/**
 * Represents chat execution resources params.
 *
 * @author Maruf Bepary
 */
export interface ChatExecutionResourcesParams {
  userId: string;
  chatId: string;
  userMessageId: string;
  model?: string;
  subagentModelId?: string;
  selectedServerIds?: string[];
  selectedKbIds?: string[];
  selectedAgentId?: string;
  selectedSkillIds?: string[];
  selectedSubagentIds?: string[];
}
