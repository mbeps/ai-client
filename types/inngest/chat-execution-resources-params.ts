/**
 * Represents chat execution resources params.
 *
 * @author Maruf Bepary
 */
export interface ChatExecutionResourcesParams {
  userId: string;
  /** Owner of the chat row; used to resolve owner-scoped config (project, agent, KB, skills, subagents). Defaults to `userId`. */
  chatOwnerId?: string;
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
